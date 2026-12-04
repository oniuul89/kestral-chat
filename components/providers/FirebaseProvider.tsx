'use client';

import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import {
  applyActionCode,
  browserPopupRedirectResolver,
  confirmPasswordReset,
  createUserWithEmailAndPassword,
  getRedirectResult,
  onAuthStateChanged,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  signOut as firebaseSignOut,
  updateProfile,
  type User as FirebaseUser,
  type UserCredential,
} from 'firebase/auth';
import { auth, googleProvider, resolvedAuthDomain, testConnection } from '@/lib/firebase/client';
import {
  formatFirebaseAuthError,
  getFirebaseErrorCode,
  getSilentRedirectFailureMessage,
  isPendingRedirectFresh,
  shouldFallbackToRedirectAuth,
} from '@/lib/firebase/auth-helpers';
import {
  bootstrapUserProfile,
  clearReadOptimizationCaches,
  subscribeAccountDeletionStatus,
  updatePresence,
} from '@/lib/firebase/messaging';
import {
  clearAccountDeletedNotice as clearStoredAccountDeletedNotice,
  DEFAULT_ACCOUNT_DELETED_MESSAGE,
  isAccountDeletedError,
  readAccountDeletedNotice,
  shouldEnforceDeletionWatch,
  writeAccountDeletedNotice,
} from '@/lib/firebase/account-deletion';
import {
  DEFAULT_PRESENCE_HEARTBEAT_MS,
  DEFAULT_PRESENCE_HIDE_DEBOUNCE_MS,
  DEFAULT_PRESENCE_IDLE_TIMEOUT_MS,
  PRESENCE_ACTIVITY_EVENT,
  shouldRunPresenceUpdate,
} from '@/lib/firebase/read-optimization';
import { isPlatformAdminUser } from '@/lib/admin/analytics';
import { isRunningInIframe } from '@/lib/messaging/alerts';
import type { UserProfile, UserSettings } from '@/types/messaging';

export { formatFirebaseAuthError };

const GOOGLE_REDIRECT_FLAG_KEY = 'kestrel_google_redirect_pending';

// Deduplicate getRedirectResult across React Strict Mode double-mounts so a
// redirect credential is never consumed and discarded by an unmounted effect.
let inflightRedirectResult: Promise<UserCredential | null> | null = null;
let redirectFailureReported = false;

function consumeInitialRedirectResult(): Promise<UserCredential | null> {
  if (!inflightRedirectResult) {
    inflightRedirectResult = getRedirectResult(auth, browserPopupRedirectResolver);
  }
  return inflightRedirectResult;
}

export interface EmailSignInResult {
  user: FirebaseUser;
  profile: UserProfile | null;
  needsVerification: boolean;
}

export interface EmailSignUpResult {
  user: FirebaseUser;
  verificationSent: boolean;
}

interface FirebaseContextValue {
  firebaseUser: FirebaseUser | null;
  profile: UserProfile | null;
  settings: UserSettings | null;
  isAdmin: boolean;
  authReady: boolean;
  bootstrapping: boolean;
  redirectAuthPending: boolean;
  signingOut: boolean;
  bootstrapError: string | null;
  accountDeletedNotice: string | null;
  clearAccountDeletedNotice: () => void;
  signInWithGoogle: (options?: { preferRedirect?: boolean }) => Promise<UserProfile | null>;
  signInWithEmail: (email: string, password: string) => Promise<EmailSignInResult>;
  signUpWithEmail: (payload: {
    displayName: string;
    email: string;
    password: string;
  }) => Promise<EmailSignUpResult>;
  resendVerificationEmail: () => Promise<void>;
  checkEmailVerification: () => Promise<boolean>;
  applyVerificationCode: (oobCode: string) => Promise<boolean>;
  sendPasswordReset: (email: string) => Promise<void>;
  confirmPasswordResetCode: (oobCode: string, newPassword: string) => Promise<void>;
  signOut: () => Promise<void>;
  retryBootstrap: () => Promise<UserProfile | null>;
  getIdToken: (forceRefresh?: boolean) => Promise<string | null>;
  setProfile: React.Dispatch<React.SetStateAction<UserProfile | null>>;
  setSettings: React.Dispatch<React.SetStateAction<UserSettings | null>>;
}

const FirebaseContext = createContext<FirebaseContextValue | null>(null);

export function FirebaseProvider({ children }: { children: React.ReactNode }) {
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [settings, setSettings] = useState<UserSettings | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [bootstrapping, setBootstrapping] = useState(false);
  const [redirectAuthPending, setRedirectAuthPending] = useState(() => {
    if (typeof window === 'undefined') return false;
    try {
      return isPendingRedirectFresh(window.sessionStorage.getItem(GOOGLE_REDIRECT_FLAG_KEY));
    } catch {
      return false;
    }
  });
  const [signingOut, setSigningOut] = useState(false);
  const [bootstrapError, setBootstrapError] = useState<string | null>(null);
  const [accountDeletedNotice, setAccountDeletedNotice] = useState<string | null>(null);
  const activeUidRef = useRef<string | null>(null);
  const loadedUidRef = useRef<string | null>(null);
  const loadedProfileRef = useRef<UserProfile | null>(null);
  const handlingDeletedUidRef = useRef<string | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const stored = readAccountDeletedNotice(window.sessionStorage);
    if (stored) {
      queueMicrotask(() => {
        setAccountDeletedNotice(stored);
      });
    }
  }, []);

  const clearAccountDeletedNotice = useCallback(() => {
    if (typeof window !== 'undefined') {
      clearStoredAccountDeletedNotice(window.sessionStorage);
    }
    setAccountDeletedNotice(null);
  }, []);

  const forceSignOutDeletedAccount = useCallback(async (uid: string) => {
    if (handlingDeletedUidRef.current === uid) return;
    handlingDeletedUidRef.current = uid;
    activeUidRef.current = null;
    loadedUidRef.current = null;
    loadedProfileRef.current = null;

    const storedNotice =
      typeof window !== 'undefined'
        ? writeAccountDeletedNotice(window.sessionStorage, DEFAULT_ACCOUNT_DELETED_MESSAGE)
        : DEFAULT_ACCOUNT_DELETED_MESSAGE;

    // Immediately unmount workspace & clear cached user state before revoking auth session
    clearReadOptimizationCaches();
    setProfile(null);
    setSettings(null);
    setFirebaseUser(null);
    setBootstrapError(null);
    setAccountDeletedNotice(storedNotice);
    setBootstrapping(false);
    setAuthReady(true);

    try {
      await firebaseSignOut(auth);
    } catch {
      // Auth session already cleared locally
    } finally {
      if (handlingDeletedUidRef.current === uid) {
        handlingDeletedUidRef.current = null;
      }
    }
  }, []);

  useEffect(() => {
    void testConnection();
  }, []);

  const syncProfileForUser = useCallback(
    async (
      nextUser: FirebaseUser,
      options?: { force?: boolean }
    ): Promise<UserProfile | null> => {
      activeUidRef.current = nextUser.uid;
      setBootstrapError(null);

      if (!nextUser.emailVerified) {
        loadedUidRef.current = null;
        loadedProfileRef.current = null;
        setProfile(null);
        setSettings(null);
        setBootstrapping(false);
        setAuthReady(true);
        return null;
      }

      if (
        !options?.force &&
        loadedUidRef.current === nextUser.uid &&
        loadedProfileRef.current
      ) {
        setBootstrapping(false);
        setAuthReady(true);
        return loadedProfileRef.current;
      }

      setBootstrapping(true);
      try {
        const res = await bootstrapUserProfile(nextUser);
        if (activeUidRef.current === nextUser.uid) {
          loadedUidRef.current = nextUser.uid;
          loadedProfileRef.current = res.user;
          setProfile(res.user);
          setSettings(res.settings);
          clearAccountDeletedNotice();
        }
        return res.user;
      } catch (err) {
        if (isAccountDeletedError(err)) {
          await forceSignOutDeletedAccount(nextUser.uid);
          return null;
        }
        if (activeUidRef.current === nextUser.uid) {
          loadedUidRef.current = null;
          loadedProfileRef.current = null;
          setBootstrapError(err instanceof Error ? err.message : 'Failed to load Firebase profile.');
        }
        return null;
      } finally {
        if (activeUidRef.current === nextUser.uid || activeUidRef.current === null) {
          setBootstrapping(false);
          setAuthReady(true);
        }
      }
    },
    [clearAccountDeletedNotice, forceSignOutDeletedAccount]
  );

  useEffect(() => {
    let cancelled = false;
    const hadPendingRedirect = (() => {
      if (typeof window === 'undefined') return false;
      try {
        return isPendingRedirectFresh(window.sessionStorage.getItem(GOOGLE_REDIRECT_FLAG_KEY));
      } catch {
        return false;
      }
    })();

    // Complete any pending Google signInWithRedirect flow on mount
    void (async () => {
      try {
        const cred = await consumeInitialRedirectResult();
        if (cancelled) return;

        if (cred?.user) {
          try {
            await cred.user.getIdToken();
          } catch {
            // Handled by syncProfileForUser
          }
          if (!cancelled) {
            setFirebaseUser(cred.user);
            await syncProfileForUser(cred.user);
          }
          return;
        }

        // Wait for Firebase Auth persistence hydration before concluding redirect failed
        if (typeof auth.authStateReady === 'function') {
          await auth.authStateReady();
        }
        if (cancelled) return;

        if (auth.currentUser) {
          setFirebaseUser(auth.currentUser);
          await syncProfileForUser(auth.currentUser);
          return;
        }

        if (hadPendingRedirect && !redirectFailureReported) {
          redirectFailureReported = true;
          setBootstrapError(
            getSilentRedirectFailureMessage({
              currentHost: typeof window !== 'undefined' ? window.location.host : '',
              authDomain: resolvedAuthDomain,
            })
          );
        }
      } catch (err) {
        if (!cancelled) {
          setBootstrapError(
            formatFirebaseAuthError(err, 'Could not complete Google redirect sign-in.')
          );
        }
      } finally {
        if (!cancelled) {
          try {
            if (typeof window !== 'undefined') {
              window.sessionStorage.removeItem(GOOGLE_REDIRECT_FLAG_KEY);
            }
          } catch {
            // Ignore storage errors
          }
          setRedirectAuthPending(false);
        }
      }
    })();

    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      setFirebaseUser(nextUser);
      if (!nextUser) {
        activeUidRef.current = null;
        loadedUidRef.current = null;
        loadedProfileRef.current = null;
        setProfile(null);
        setSettings(null);
        setBootstrapping(false);
        setAuthReady(true);
        return;
      }

      await syncProfileForUser(nextUser);
    });

    return () => {
      cancelled = true;
      unsub();
    };
  }, [syncProfileForUser]);

  // Real-time forced logout if an administrator deletes this account while active
  useEffect(() => {
    const uid = firebaseUser?.uid ?? null;
    const isAdminUser = isPlatformAdminUser(firebaseUser);
    if (!shouldEnforceDeletionWatch({ uid, isAdmin: isAdminUser }) || !uid) {
      return;
    }

    const unsub = subscribeAccountDeletionStatus(uid, () => {
      void forceSignOutDeletedAccount(uid);
    });
    return () => {
      unsub();
    };
  }, [firebaseUser, forceSignOutDeletedAccount]);

  // Online presence lifecycle (verified accounts only):
  // - Idle tabs (5 min without interaction) and hidden tabs stop ALL heartbeats (0 background writes).
  // - Tab hiding uses a 12s debounce (0 writes for quick tab flips; guaranteed offline write if away).
  // - pagehide / beforeunload / network offline immediately attempt a single offline write.
  // - Active users refresh lastSeenAt every 5 min; viewers expire stale online flags automatically at 7 min.
  useEffect(() => {
    if (!firebaseUser || !firebaseUser.emailVerified) return;
    const uid = firebaseUser.uid;
    let lastWrittenAtMs = Date.now();
    let lastOnlineState: boolean | null = true;
    let lastActivityAtMs = Date.now();
    let isIdle = false;
    let hideDebounceTimer: ReturnType<typeof setTimeout> | null = null;
    let idleTimer: ReturnType<typeof setTimeout> | null = null;

    const clearHideTimer = () => {
      if (hideDebounceTimer !== null) {
        clearTimeout(hideDebounceTimer);
        hideDebounceTimer = null;
      }
    };

    const clearIdleTimer = () => {
      if (idleTimer !== null) {
        clearTimeout(idleTimer);
        idleTimer = null;
      }
    };

    const triggerPresence = (
      reason: 'heartbeat' | 'visibility' | 'idle' | 'activity' | 'unload' | 'offline',
      nextOnlineState: boolean
    ) => {
      const nowMs = Date.now();
      const isVisible =
        typeof document === 'undefined' || document.visibilityState === 'visible';
      if (
        !shouldRunPresenceUpdate({
          reason,
          isVisible,
          isIdle,
          nextOnlineState,
          lastOnlineState,
          lastWrittenAtMs,
          nowMs,
        })
      ) {
        return;
      }
      lastWrittenAtMs = nowMs;
      lastOnlineState = nextOnlineState;
      void updatePresence(uid, nextOnlineState);
    };

    const scheduleIdleCheck = () => {
      clearIdleTimer();
      const isVisible =
        typeof document === 'undefined' || document.visibilityState === 'visible';
      if (!isVisible) return;
      idleTimer = setTimeout(() => {
        const nowMs = Date.now();
        if (nowMs - lastActivityAtMs >= DEFAULT_PRESENCE_IDLE_TIMEOUT_MS) {
          isIdle = true;
          triggerPresence('idle', false);
        } else {
          scheduleIdleCheck();
        }
      }, DEFAULT_PRESENCE_IDLE_TIMEOUT_MS);
    };

    const handleUserActivity = () => {
      const nowMs = Date.now();
      // Throttle in-memory activity timestamp updates to at most once per second (0 Firestore cost)
      if (nowMs - lastActivityAtMs < 1000 && !isIdle && lastOnlineState === true) {
        return;
      }
      lastActivityAtMs = nowMs;
      const wasIdle = isIdle;
      isIdle = false;
      scheduleIdleCheck();
      if (
        (wasIdle || lastOnlineState === false) &&
        (typeof document === 'undefined' || document.visibilityState === 'visible')
      ) {
        clearHideTimer();
        triggerPresence('activity', true);
      }
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        clearHideTimer();
        lastActivityAtMs = Date.now();
        isIdle = false;
        scheduleIdleCheck();
        triggerPresence('visibility', true);
      } else {
        clearIdleTimer();
        clearHideTimer();
        hideDebounceTimer = setTimeout(() => {
          hideDebounceTimer = null;
          if (document.visibilityState !== 'visible') {
            triggerPresence('visibility', false);
          }
        }, DEFAULT_PRESENCE_HIDE_DEBOUNCE_MS);
      }
    };

    const handleUnload = () => {
      clearHideTimer();
      clearIdleTimer();
      triggerPresence('unload', false);
    };

    const handleNetworkOffline = () => {
      clearHideTimer();
      clearIdleTimer();
      triggerPresence('offline', false);
    };

    const handleNetworkOnline = () => {
      if (document.visibilityState === 'visible') {
        lastActivityAtMs = Date.now();
        isIdle = false;
        scheduleIdleCheck();
        triggerPresence('activity', true);
      }
    };

    const heartbeat = setInterval(() => {
      if (Date.now() - lastActivityAtMs >= DEFAULT_PRESENCE_IDLE_TIMEOUT_MS) {
        if (!isIdle) {
          isIdle = true;
          triggerPresence('idle', false);
        }
        return;
      }
      triggerPresence('heartbeat', true);
    }, DEFAULT_PRESENCE_HEARTBEAT_MS);

    scheduleIdleCheck();

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('pagehide', handleUnload);
    window.addEventListener('beforeunload', handleUnload);
    window.addEventListener('offline', handleNetworkOffline);
    window.addEventListener('online', handleNetworkOnline);
    window.addEventListener('pointerdown', handleUserActivity, { passive: true });
    window.addEventListener('keydown', handleUserActivity, { passive: true });
    window.addEventListener('touchstart', handleUserActivity, { passive: true });
    window.addEventListener('focus', handleUserActivity);
    window.addEventListener(PRESENCE_ACTIVITY_EVENT, handleUserActivity);

    return () => {
      clearHideTimer();
      clearIdleTimer();
      clearInterval(heartbeat);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('pagehide', handleUnload);
      window.removeEventListener('beforeunload', handleUnload);
      window.removeEventListener('offline', handleNetworkOffline);
      window.removeEventListener('online', handleNetworkOnline);
      window.removeEventListener('pointerdown', handleUserActivity);
      window.removeEventListener('keydown', handleUserActivity);
      window.removeEventListener('touchstart', handleUserActivity);
      window.removeEventListener('focus', handleUserActivity);
      window.removeEventListener(PRESENCE_ACTIVITY_EVENT, handleUserActivity);
    };
  }, [firebaseUser]);

  const signInWithGoogle = useCallback(
    async (options?: { preferRedirect?: boolean }): Promise<UserProfile | null> => {
      const embedded = isRunningInIframe();
      const currentHost = typeof window !== 'undefined' ? window.location.host : '';

      const startRedirect = async (): Promise<null> => {
        setBootstrapError(null);
        inflightRedirectResult = null;
        redirectFailureReported = false;
        try {
          if (typeof window !== 'undefined') {
            window.sessionStorage.setItem(GOOGLE_REDIRECT_FLAG_KEY, String(Date.now()));
          }
        } catch {
          // Ignore storage restrictions
        }
        setRedirectAuthPending(true);
        await signInWithRedirect(auth, googleProvider, browserPopupRedirectResolver);
        return null;
      };

      if (options?.preferRedirect && !embedded) {
        return startRedirect();
      }

      // Invoke signInWithPopup immediately inside the click turn before React state updates
      // so the browser preserves user-gesture activation for window.open().
      const popupPromise = signInWithPopup(auth, googleProvider, browserPopupRedirectResolver);
      setBootstrapError(null);

      try {
        const cred = await popupPromise;
        try {
          await cred.user.getIdToken();
        } catch {
          // Let syncProfileForUser surface any auth failure
        }
        setFirebaseUser(cred.user);
        return syncProfileForUser(cred.user);
      } catch (err) {
        const code = getFirebaseErrorCode(err);
        if (
          shouldFallbackToRedirectAuth({
            errorCode: code,
            isEmbeddedIframe: embedded,
            currentHost,
            authDomain: resolvedAuthDomain,
          })
        ) {
          return startRedirect();
        }
        throw err;
      }
    },
    [syncProfileForUser]
  );

  const retryBootstrap = useCallback(async (): Promise<UserProfile | null> => {
    const current = auth.currentUser;
    if (!current) return null;
    try {
      await current.getIdToken(true);
    } catch {
      // Ignore refresh error and proceed
    }
    return syncProfileForUser(current, { force: true });
  }, [syncProfileForUser]);

  const signInWithEmail = useCallback(
    async (email: string, password: string): Promise<EmailSignInResult> => {
      setBootstrapError(null);
      const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
      setFirebaseUser(cred.user);
      if (!cred.user.emailVerified) {
        setProfile(null);
        setSettings(null);
        setBootstrapping(false);
        setAuthReady(true);
        return { user: cred.user, profile: null, needsVerification: true };
      }
      const userProfile = await syncProfileForUser(cred.user);
      return { user: cred.user, profile: userProfile, needsVerification: false };
    },
    [syncProfileForUser]
  );

  const signUpWithEmail = useCallback(
    async ({
      displayName,
      email,
      password,
    }: {
      displayName: string;
      email: string;
      password: string;
    }): Promise<EmailSignUpResult> => {
      setBootstrapError(null);
      clearAccountDeletedNotice();
      const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
      const trimmedName = displayName.trim();
      if (trimmedName) {
        await updateProfile(cred.user, { displayName: trimmedName.slice(0, 60) });
      }
      await sendEmailVerification(cred.user);
      setFirebaseUser(cred.user);
      setProfile(null);
      setSettings(null);
      setBootstrapping(false);
      setAuthReady(true);
      return { user: cred.user, verificationSent: true };
    },
    [clearAccountDeletedNotice]
  );

  const resendVerificationEmail = useCallback(async (): Promise<void> => {
    const current = auth.currentUser;
    if (!current) {
      throw new Error('No active account session found. Please sign in again.');
    }
    await sendEmailVerification(current);
  }, []);

  const checkEmailVerification = useCallback(async (): Promise<boolean> => {
    const current = auth.currentUser;
    if (!current) return false;
    await current.reload();
    const refreshed = auth.currentUser;
    if (!refreshed) return false;
    setFirebaseUser(refreshed);
    if (!refreshed.emailVerified) {
      return false;
    }
    await refreshed.getIdToken(true);
    await syncProfileForUser(refreshed);
    return true;
  }, [syncProfileForUser]);

  const applyVerificationCode = useCallback(
    async (oobCode: string): Promise<boolean> => {
      await applyActionCode(auth, oobCode);
      const current = auth.currentUser;
      if (!current) return true;
      await current.reload();
      const refreshed = auth.currentUser;
      if (!refreshed) return true;
      setFirebaseUser(refreshed);
      if (refreshed.emailVerified) {
        await refreshed.getIdToken(true);
        await syncProfileForUser(refreshed);
      }
      return true;
    },
    [syncProfileForUser]
  );

  const sendPasswordReset = useCallback(async (email: string): Promise<void> => {
    await sendPasswordResetEmail(auth, email.trim());
  }, []);

  const confirmPasswordResetCode = useCallback(
    async (oobCode: string, newPassword: string): Promise<void> => {
      await confirmPasswordReset(auth, oobCode, newPassword);
    },
    []
  );

  const signOut = useCallback(async () => {
    setSigningOut(true);
    const uid = auth.currentUser?.uid;
    activeUidRef.current = null;
    loadedUidRef.current = null;
    loadedProfileRef.current = null;
    try {
      if (uid && auth.currentUser?.emailVerified) {
        await Promise.race([
          updatePresence(uid, false),
          new Promise<void>((resolve) => setTimeout(resolve, 400)),
        ]);
      }
      await firebaseSignOut(auth);
    } finally {
      clearReadOptimizationCaches();
      setFirebaseUser(null);
      setProfile(null);
      setSettings(null);
      setBootstrapError(null);
      setBootstrapping(false);
      setAuthReady(true);
      setSigningOut(false);
    }
  }, []);

  const getIdToken = useCallback(async (forceRefresh = false) => {
    if (!auth.currentUser) return null;
    return auth.currentUser.getIdToken(forceRefresh);
  }, []);

  const isAdmin = isPlatformAdminUser(firebaseUser);

  return (
    <FirebaseContext.Provider
      value={{
        firebaseUser,
        profile,
        settings,
        isAdmin,
        authReady,
        bootstrapping,
        redirectAuthPending,
        signingOut,
        bootstrapError,
        accountDeletedNotice,
        clearAccountDeletedNotice,
        signInWithGoogle,
        signInWithEmail,
        signUpWithEmail,
        resendVerificationEmail,
        checkEmailVerification,
        applyVerificationCode,
        sendPasswordReset,
        confirmPasswordResetCode,
        signOut,
        retryBootstrap,
        getIdToken,
        setProfile,
        setSettings,
      }}
    >
      {children}
    </FirebaseContext.Provider>
  );
}

export function useFirebaseAuth(): FirebaseContextValue {
  const ctx = useContext(FirebaseContext);
  if (!ctx) {
    throw new Error('useFirebaseAuth must be used inside FirebaseProvider');
  }
  return ctx;
}
