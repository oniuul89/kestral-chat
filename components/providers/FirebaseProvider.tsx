'use client';

import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import {
  applyActionCode,
  confirmPasswordReset,
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut as firebaseSignOut,
  updateProfile,
  type User as FirebaseUser,
} from 'firebase/auth';
import { auth, googleProvider, testConnection } from '@/lib/firebase/client';
import { bootstrapUserProfile, updatePresence } from '@/lib/firebase/messaging';
import { checkIsExplicitAdminDoc } from '@/lib/firebase/admin';
import { isPlatformAdminUser, PRIMARY_ADMIN_EMAIL } from '@/lib/admin/analytics';
import type { UserProfile, UserSettings } from '@/types/messaging';

export function formatFirebaseAuthError(err: unknown, fallback = 'Authentication failed.'): string {
  const code =
    err && typeof err === 'object' && 'code' in err ? String((err as { code?: string }).code) : '';

  switch (code) {
    case 'auth/operation-not-allowed':
      return 'Email/Password sign-in is not yet enabled in Firebase Console (Authentication → Sign-in method → Email/Password). Enable it there or Continue with Google.';
    case 'auth/email-already-in-use':
      return 'An account with this email already exists. Switch to Sign in to continue.';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Incorrect email or password. Double-check your credentials or reset your password.';
    case 'auth/weak-password':
      return 'Password must be at least 6 characters long.';
    case 'auth/invalid-email':
      return 'Please enter a valid email address.';
    case 'auth/too-many-requests':
      return 'Too many attempts. Please wait a moment before trying again.';
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return 'Google sign-in window was closed before completing.';
    case 'auth/popup-blocked':
      return 'Popups are blocked by your browser. Please allow popups for this site and try again.';
    case 'auth/unauthorized-domain':
      return 'This preview domain is not yet authorized in Firebase Authentication settings.';
    case 'auth/expired-action-code':
    case 'auth/invalid-action-code':
      return 'This verification or reset link has expired or already been used.';
    default:
      return err instanceof Error && err.message ? err.message : fallback;
  }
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
  signingOut: boolean;
  bootstrapError: string | null;
  signInWithGoogle: () => Promise<UserProfile | null>;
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
  const [hasAdminDoc, setHasAdminDoc] = useState(false);
  const [authReady, setAuthReady] = useState(false);
  const [bootstrapping, setBootstrapping] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [bootstrapError, setBootstrapError] = useState<string | null>(null);
  const activeUidRef = useRef<string | null>(null);

  useEffect(() => {
    void testConnection();
  }, []);

  const syncProfileForUser = useCallback(async (nextUser: FirebaseUser): Promise<UserProfile | null> => {
    activeUidRef.current = nextUser.uid;
    setBootstrapError(null);

    if (!nextUser.emailVerified) {
      setProfile(null);
      setSettings(null);
      setHasAdminDoc(false);
      setBootstrapping(false);
      setAuthReady(true);
      return null;
    }

    setBootstrapping(true);
    try {
      const isPrimary = (nextUser.email || '').trim().toLowerCase() === PRIMARY_ADMIN_EMAIL;
      const [res, explicitAdmin] = await Promise.all([
        bootstrapUserProfile(nextUser),
        isPrimary ? Promise.resolve(false) : checkIsExplicitAdminDoc(nextUser.uid),
      ]);
      if (activeUidRef.current === nextUser.uid) {
        setProfile(res.user);
        setSettings(res.settings);
        setHasAdminDoc(explicitAdmin);
      }
      return res.user;
    } catch (err) {
      if (activeUidRef.current === nextUser.uid) {
        setBootstrapError(err instanceof Error ? err.message : 'Failed to load Firebase profile.');
      }
      return null;
    } finally {
      if (activeUidRef.current === nextUser.uid || activeUidRef.current === null) {
        setBootstrapping(false);
        setAuthReady(true);
      }
    }
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      setFirebaseUser(nextUser);
      if (!nextUser) {
        activeUidRef.current = null;
        setProfile(null);
        setSettings(null);
        setHasAdminDoc(false);
        setBootstrapError(null);
        setBootstrapping(false);
        setAuthReady(true);
        return;
      }

      await syncProfileForUser(nextUser);
    });

    return () => unsub();
  }, [syncProfileForUser]);

  // Online presence heartbeat & visibility tracking (verified accounts only)
  useEffect(() => {
    if (!firebaseUser || !firebaseUser.emailVerified) return;
    const uid = firebaseUser.uid;

    const handleVisibility = () => {
      void updatePresence(uid, document.visibilityState === 'visible');
    };
    const handleUnload = () => {
      void updatePresence(uid, false);
    };

    const heartbeat = setInterval(() => {
      if (document.visibilityState === 'visible') {
        void updatePresence(uid, true);
      }
    }, 45_000);

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('beforeunload', handleUnload);
    return () => {
      clearInterval(heartbeat);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('beforeunload', handleUnload);
    };
  }, [firebaseUser]);

  const signInWithGoogle = useCallback(async (): Promise<UserProfile | null> => {
    setBootstrapError(null);
    const cred = await signInWithPopup(auth, googleProvider);
    try {
      await cred.user.getIdToken();
    } catch {
      // Let syncProfileForUser surface any auth failure
    }
    setFirebaseUser(cred.user);
    return syncProfileForUser(cred.user);
  }, [syncProfileForUser]);

  const retryBootstrap = useCallback(async (): Promise<UserProfile | null> => {
    const current = auth.currentUser;
    if (!current) return null;
    try {
      await current.getIdToken(true);
    } catch {
      // Ignore refresh error and proceed
    }
    return syncProfileForUser(current);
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
    []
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
    try {
      if (uid && auth.currentUser?.emailVerified) {
        await Promise.race([
          updatePresence(uid, false),
          new Promise<void>((resolve) => setTimeout(resolve, 400)),
        ]);
      }
      await firebaseSignOut(auth);
    } finally {
      setFirebaseUser(null);
      setProfile(null);
      setSettings(null);
      setHasAdminDoc(false);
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

  const isAdmin = isPlatformAdminUser(firebaseUser, hasAdminDoc);

  return (
    <FirebaseContext.Provider
      value={{
        firebaseUser,
        profile,
        settings,
        isAdmin,
        authReady,
        bootstrapping,
        signingOut,
        bootstrapError,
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
