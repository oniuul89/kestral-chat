import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import type { User as FirebaseUser } from 'firebase/auth';
import { auth, db } from './client';
import { handleFirestoreError, OperationType } from './errors';
import { AccountDeletedError, isAccountDeletedError } from './account-deletion';
import {
  computePresenceExpiresAt,
  DEFAULT_BLOCK_CACHE_TTL_MS,
  DEFAULT_GROUP_MEMBERS_CACHE_TTL_MS,
  DEFAULT_PROFILE_CACHE_TTL_MS,
  isUserEffectivelyOnline,
  shouldSubscribeLiveMembers,
  shouldWriteSharedMemberReceipt,
  TtlDocCache,
} from './read-optimization';
import { computeMessageDeliveryStatus } from '@/lib/messaging/receipts';
import { computeSidebarLastMessageStatus } from '@/lib/messaging/realtime';
import { shouldAcceptIncomingCallOffer } from '@/lib/messaging/call-state';
import {
  AVATAR_DATA_URL_MAX,
  compactAvatarUrlForMessage,
  isSafeAvatarUrl,
  MESSAGE_AVATAR_URL_MAX,
} from '@/lib/messaging/avatar';
import {
  resolveMemberDisplayName,
  validateGroupNickname,
  type GroupNicknameMemberLike,
} from '@/lib/messaging/group-nickname';
import {
  extractDirectParticipantUids,
  shouldHideDirectConversationForMissingPeer,
} from '@/lib/admin/user-purge';
import type {
  AttachmentItem,
  ConversationMemberItem,
  ConversationSummary,
  MemberRole,
  MessageItem,
  MessageReactionSummary,
  MessageReceiptItem,
  MessageType,
  NotificationPreferences,
  PrivacyPreferences,
  PublicProfile,
  ReplyPreview,
  ThemePreference,
  UserProfile,
  UserSettings,
} from '@/types/messaging';

export const BLUEPRINT_LIMITS = {
  UID_MAX: 128,
  USERNAME_MIN: 3,
  USERNAME_MAX: 24,
  USERNAME_REGEX: /^[a-z0-9_]{3,24}$/,
  DISPLAY_NAME_MAX: 60,
  BIO_MAX: 240,
  AVATAR_URL_MAX: AVATAR_DATA_URL_MAX,
  MESSAGE_AVATAR_URL_MAX: MESSAGE_AVATAR_URL_MAX,
  GROUP_TITLE_MAX: 80,
  GROUP_DESC_MAX: 280,
  MESSAGE_BODY_MAX: 4000,
  MESSAGE_PREVIEW_MAX: 240,
  ATTACHMENTS_MAX: 5,
  REPORT_DETAILS_MAX: 500,
} as const;

export const DEFAULT_NOTIFICATIONS: NotificationPreferences = {
  inApp: false,
  browser: true,
  sound: true,
  preview: true,
};

export const DEFAULT_PRIVACY: PrivacyPreferences = {
  showOnline: true,
  showLastSeen: true,
  readReceipts: true,
  discoverableByUsername: true,
};

// Shared TTL caches eliminate duplicate /users/{uid} and /blocks reads across
// sidebar conversations, contacts, blocked lists, and modals.
const userProfileCache = new TtlDocCache<Record<string, unknown> | null>({
  ttlMs: DEFAULT_PROFILE_CACHE_TTL_MS,
  maxEntries: 300,
});

function isPermissionDeniedError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const code = 'code' in error ? String((error as { code?: unknown }).code || '') : '';
  return code === 'permission-denied' || code.endsWith('/permission-denied');
}

const peerBlockCache = new TtlDocCache<boolean>({
  ttlMs: DEFAULT_BLOCK_CACHE_TTL_MS,
  maxEntries: 200,
});

const groupMembersCache = new TtlDocCache<ConversationMemberItem[]>({
  ttlMs: DEFAULT_GROUP_MEMBERS_CACHE_TTL_MS,
  maxEntries: 100,
});

const liveMembersCache = new Map<string, ConversationMemberItem[]>();
const liveDeliveredCache = new Map<string, Map<string, string | null>>();

export function clearReadOptimizationCaches(): void {
  userProfileCache.clear();
  peerBlockCache.clear();
  groupMembersCache.clear();
  liveMembersCache.clear();
  liveDeliveredCache.clear();
}

export function invalidateCachedGroupMembers(conversationId: string): void {
  if (!conversationId) return;
  groupMembersCache.invalidate(conversationId);
  liveMembersCache.delete(conversationId);
}

function mapRawMemberDocsToItems(
  rawDocs: Array<{ id: string; data: Record<string, unknown> }>,
  currentUid: string
): { items: ConversationMemberItem[]; deliveredMap: Map<string, string | null> } {
  const deliveredMap = new Map<string, string | null>();
  const items: ConversationMemberItem[] = rawDocs.map(({ id, data: m }) => {
    deliveredMap.set(id, toOptionalIso(m.lastDeliveredAt));
    const peerRaw = userProfileCache.get(id) ?? undefined;
    const showOnline = peerRaw ? peerRaw.showOnline !== false : true;
    const showLastSeen = peerRaw ? peerRaw.showLastSeen !== false : true;
    const profileDisplayName = String((peerRaw?.displayName ?? m.displayName) || 'User');
    const rawGroupNickname =
      typeof m.groupNickname === 'string' && m.groupNickname.trim()
        ? m.groupNickname.trim()
        : null;
    return {
      userId: id,
      username: String((peerRaw?.username ?? m.username) || 'user'),
      displayName: rawGroupNickname || profileDisplayName,
      profileDisplayName,
      groupNickname: rawGroupNickname,
      avatarUrl:
        peerRaw !== undefined
          ? peerRaw.avatarUrl
            ? String(peerRaw.avatarUrl)
            : null
          : m.avatarUrl
            ? String(m.avatarUrl)
            : null,
      bio: peerRaw ? String(peerRaw.bio || '') : '',
      role: (m.role as MemberRole) || 'member',
      joinedAt: toIso(m.joinedAt),
      lastReadAt: toOptionalIso(m.lastReadAt),
      lastSeenAt: showLastSeen && peerRaw ? toOptionalIso(peerRaw.lastSeenAt) : null,
      isOnline:
        id === currentUid
          ? true
          : peerRaw
            ? isUserEffectivelyOnline({
                isOnline: Boolean(peerRaw.isOnline),
                lastSeenAt: toOptionalIso(peerRaw.lastSeenAt),
                showOnline,
              })
            : false,
      presenceExpiresAt:
        id === currentUid
          ? null
          : showOnline && peerRaw
            ? computePresenceExpiresAt(Boolean(peerRaw.isOnline), toOptionalIso(peerRaw.lastSeenAt))
            : null,
    };
  });
  return { items, deliveredMap };
}

export async function refreshConversationMembers(
  conversationId: string,
  currentUid: string,
  options?: { force?: boolean }
): Promise<ConversationMemberItem[]> {
  if (options?.force) {
    groupMembersCache.invalidate(conversationId);
  }
  const items = await groupMembersCache.getOrFetch(conversationId, async () => {
    const snap = await getDocs(collection(db, 'conversations', conversationId, 'members'));
    const rawDocs = snap.docs.map((d) => ({
      id: d.id,
      data: d.data({ serverTimestamps: 'estimate' }) as Record<string, unknown>,
    }));
    const { items: mapped, deliveredMap } = mapRawMemberDocsToItems(rawDocs, currentUid);
    liveMembersCache.set(conversationId, mapped);
    liveDeliveredCache.set(conversationId, deliveredMap);
    return mapped;
  });
  liveMembersCache.set(conversationId, items);
  return items;
}

export function invalidateCachedUserProfile(uid: string): void {
  if (!uid) return;
  userProfileCache.invalidate(uid);
}

async function getCachedUserProfileRaw(
  uid: string
): Promise<Record<string, unknown> | null> {
  if (!uid) return null;
  return userProfileCache.getOrFetch(uid, async () => {
    const snap = await getDoc(doc(db, 'users', uid));
    if (!snap.exists()) return null;
    return snap.data({ serverTimestamps: 'estimate' }) as Record<string, unknown>;
  });
}

async function getCachedPeerBlockedMe(
  targetUid: string,
  currentUid: string
): Promise<boolean> {
  if (!targetUid || !currentUid || targetUid === currentUid) return false;
  const key = `${targetUid}:${currentUid}`;
  return peerBlockCache.getOrFetch(key, async () => {
    try {
      const bSnap = await getDoc(doc(db, 'users', targetUid, 'blocks', currentUid));
      return bSnap.exists();
    } catch {
      return false;
    }
  });
}

/**
 * Attaches a single live listener ONLY for the currently open direct chat's peer,
 * keeping online/last-seen/profile updates real-time while eliminating up to 120
 * background user listeners that previously amplified idle presence heartbeats.
 */
export function subscribeActivePeerProfile(
  peerUid: string,
  onChange: (profile: PublicProfile | null) => void,
  flags?: { isContact?: boolean; isBlocked?: boolean }
): Unsubscribe {
  if (!peerUid) {
    return () => undefined;
  }
  const path = `users/${peerUid}`;
  return onSnapshot(
    doc(db, 'users', peerUid),
    (snap) => {
      if (!snap.exists()) {
        userProfileCache.set(peerUid, null);
        onChange(null);
        return;
      }
      const raw = snap.data({ serverTimestamps: 'estimate' }) as Record<string, unknown>;
      userProfileCache.set(peerUid, raw);
      onChange(mapUserDocToPublicProfile(peerUid, raw, flags));
    },
    (error) => {
      if (!auth.currentUser) return;
      handleFirestoreError(error, OperationType.GET, path);
    }
  );
}

function clampStr(val: string | null | undefined, max: number): string {
  return (val ?? '').trim().slice(0, max);
}

function sanitizeAvatarForWrite(val: unknown): string {
  const trimmed = clampStr(typeof val === 'string' ? val : '', BLUEPRINT_LIMITS.AVATAR_URL_MAX);
  return isSafeAvatarUrl(trimmed) ? trimmed : '';
}

function toIso(ts: unknown): string {
  if (ts instanceof Timestamp) {
    return ts.toDate().toISOString();
  }
  if (ts && typeof ts === 'object' && 'toDate' in ts && typeof (ts as { toDate: () => Date }).toDate === 'function') {
    return (ts as { toDate: () => Date }).toDate().toISOString();
  }
  if (typeof ts === 'string' && ts) return ts;
  return new Date().toISOString();
}

function toOptionalIso(ts: unknown): string | null {
  if (!ts) return null;
  return toIso(ts);
}

function generateDefaultUsername(firebaseUser: FirebaseUser): string {
  const emailPrefix = firebaseUser.email?.split('@')[0] || '';
  const nameRaw = emailPrefix || firebaseUser.displayName || 'kestrel';
  const cleaned = nameRaw
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 15);
  const base = cleaned.length >= 2 ? cleaned : 'user';
  const suffix = firebaseUser.uid.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 6) || '101';
  return `${base}_${suffix}`.slice(0, BLUEPRINT_LIMITS.USERNAME_MAX);
}

function encodeReactionDocId(messageId: string, userId: string, emoji: string): string {
  const hex = Array.from(emoji)
    .map((c) => (c.codePointAt(0) ?? 0).toString(16))
    .join('_');
  return `${messageId}__${userId}__${hex}`.slice(0, 128);
}

export function normalizeUsernameInput(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, '_')
    .slice(0, BLUEPRINT_LIMITS.USERNAME_MAX);
}

export function mapUserDocToProfile(
  uid: string,
  data: Record<string, unknown>,
  email: string,
  emailVerified: boolean
): UserProfile {
  const rawLastSeen = toOptionalIso(data.lastSeenAt);
  return {
    id: uid,
    email,
    username: String(data.username || 'user'),
    displayName: String(data.displayName || 'Kestrel User'),
    avatarUrl: data.avatarUrl ? String(data.avatarUrl) : null,
    bio: String(data.bio || ''),
    emailVerified,
    onboardingCompleted: Boolean(data.onboardingCompleted),
    lastSeenAt: rawLastSeen,
    createdAt: toIso(data.createdAt),
    isOnline: isUserEffectivelyOnline({
      isOnline: Boolean(data.isOnline),
      lastSeenAt: rawLastSeen,
    }),
    isSuspended: Boolean(data.isSuspended),
  };
}

export function mapUserDocToPublicProfile(
  uid: string,
  data: Record<string, unknown>,
  flags?: { isContact?: boolean; isBlocked?: boolean }
): PublicProfile {
  const showOnline = data.showOnline !== false;
  const showLastSeen = data.showLastSeen !== false;
  const rawLastSeen = toOptionalIso(data.lastSeenAt);
  const rawOnline = Boolean(data.isOnline);
  return {
    id: uid,
    username: String(data.username || 'user'),
    displayName: String(data.displayName || 'Kestrel User'),
    avatarUrl: data.avatarUrl ? String(data.avatarUrl) : null,
    bio: String(data.bio || ''),
    lastSeenAt: showLastSeen ? rawLastSeen : null,
    isOnline: isUserEffectivelyOnline({
      isOnline: rawOnline,
      lastSeenAt: rawLastSeen,
      showOnline,
    }),
    presenceExpiresAt: showOnline ? computePresenceExpiresAt(rawOnline, rawLastSeen) : null,
    isContact: flags?.isContact ?? false,
    isBlocked: flags?.isBlocked ?? false,
  };
}

export async function checkIsUserDeleted(
  uid: string
): Promise<{ deleted: boolean; reason?: string }> {
  if (!uid) return { deleted: false };
  try {
    const snap = await getDoc(doc(db, 'deletedUsers', uid));
    if (!snap.exists()) return { deleted: false };
    const data = snap.data() as Record<string, unknown>;
    return {
      deleted: true,
      reason: typeof data.reason === 'string' ? data.reason : undefined,
    };
  } catch {
    return { deleted: false };
  }
}

/**
 * Watches a single lightweight document (/deletedUsers/{uid}) so that if an
 * administrator deletes this account, the active client logs out immediately.
 * Costs 1 read on session start and 0 ongoing reads unless deleted.
 */
export function subscribeAccountDeletionStatus(
  uid: string,
  onDeleted: (reason?: string) => void
): Unsubscribe {
  if (!uid) return () => undefined;
  return onSnapshot(
    doc(db, 'deletedUsers', uid),
    (snap) => {
      if (snap.exists()) {
        const data = snap.data() as Record<string, unknown>;
        onDeleted(typeof data.reason === 'string' ? data.reason : undefined);
      }
    },
    () => {
      // Ignore transient listener errors during sign-out or offline transitions
    }
  );
}

const inflightBootstraps = new Map<
  string,
  Promise<{ user: UserProfile; settings: UserSettings }>
>();

export async function bootstrapUserProfile(firebaseUser: FirebaseUser): Promise<{
  user: UserProfile;
  settings: UserSettings;
}> {
  if (!firebaseUser.emailVerified) {
    throw new Error('Please verify your email address before initializing your Kestrel workspace.');
  }
  const uid = firebaseUser.uid;
  const existing = inflightBootstraps.get(uid);
  if (existing) {
    return existing;
  }

  const run = (async () => {
    const userPath = `users/${uid}`;
    const settingsPath = `users/${uid}/private/settings`;
    const userRef = doc(db, 'users', uid);
    const settingsRef = doc(db, 'users', uid, 'private', 'settings');
    const deletedRef = doc(db, 'deletedUsers', uid);

    const safeEmail = clampStr(firebaseUser.email || `${uid}@kestrel.local`, 160);
    const safeDisplayName =
      clampStr(firebaseUser.displayName, BLUEPRINT_LIMITS.DISPLAY_NAME_MAX) || 'Kestrel User';
    const safeAvatarUrl = sanitizeAvatarForWrite(firebaseUser.photoURL);
    const defaultUsername = generateDefaultUsername(firebaseUser);

    // Ensure the Firebase Auth ID token is minted before the first Firestore RPC
    try {
      await firebaseUser.getIdToken();
    } catch {
      // Proceed and let Firestore surface any auth error
    }

    const executeBootstrapTx = async (): Promise<{
      userData: Record<string, unknown>;
      settingsData: Record<string, unknown>;
    }> => {
      let txOp: OperationType = OperationType.WRITE;
      let txPath = userPath;
      let resolvedUserData: Record<string, unknown> = {};
      let resolvedSettingsData: Record<string, unknown> = {};

      try {
        await runTransaction(db, async (tx) => {
          txOp = OperationType.GET;
          txPath = `deletedUsers/${uid}`;
          const deletedSnap = await tx.get(deletedRef);
          if (deletedSnap.exists()) {
            const deletedData = (deletedSnap.data() || {}) as Record<string, unknown>;
            throw new AccountDeletedError(
              typeof deletedData.reason === 'string' ? deletedData.reason : undefined
            );
          }

          txPath = userPath;
          const userSnap = await tx.get(userRef);

          txPath = settingsPath;
          const settingsSnap = await tx.get(settingsRef);

          const nowIso = new Date().toISOString();

          if (!userSnap.exists()) {
            txOp = OperationType.CREATE;
            txPath = userPath;
            const newProfilePayload = {
              uid,
              username: defaultUsername,
              displayName: safeDisplayName,
              avatarUrl: safeAvatarUrl,
              bio: '',
              onboardingCompleted: false,
              discoverableByUsername: true,
              showOnline: true,
              showLastSeen: true,
              isOnline: true,
              lastSeenAt: serverTimestamp(),
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            };
            tx.set(userRef, newProfilePayload);
            resolvedUserData = {
              ...newProfilePayload,
              lastSeenAt: nowIso,
              createdAt: nowIso,
              updatedAt: nowIso,
            };
          } else {
            txOp = OperationType.UPDATE;
            txPath = userPath;
            const existingUser = (userSnap.data() || {}) as Record<string, unknown>;
            tx.update(userRef, {
              isOnline: true,
              lastSeenAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
            resolvedUserData = {
              ...existingUser,
              isOnline: true,
              lastSeenAt: nowIso,
              updatedAt: nowIso,
            };
          }

          if (!settingsSnap.exists()) {
            txOp = OperationType.CREATE;
            txPath = settingsPath;
            const newSettingsPayload = {
              uid,
              email: safeEmail,
              theme: 'light',
              notificationPreferences: DEFAULT_NOTIFICATIONS,
              privacyPreferences: DEFAULT_PRIVACY,
              updatedAt: serverTimestamp(),
            };
            tx.set(settingsRef, newSettingsPayload);
            resolvedSettingsData = {
              ...newSettingsPayload,
              updatedAt: nowIso,
            };
          } else {
            resolvedSettingsData = (settingsSnap.data() || {}) as Record<string, unknown>;
          }
        });
      } catch (error) {
        if (isAccountDeletedError(error)) {
          throw error;
        }
        const errCode =
          error && typeof error === 'object' && 'code' in error
            ? String((error as { code?: string }).code)
            : '';
        const errMsg = error instanceof Error ? error.message : String(error);
        const isPermDenied =
          errCode === 'permission-denied' ||
          errMsg.toLowerCase().includes('missing or insufficient permissions');
        if (isPermDenied) {
          throw Object.assign(new Error(errMsg), {
            __bootstrapRetryable: true,
            __txOp: txOp,
            __txPath: txPath,
            __cause: error,
          });
        }
        handleFirestoreError(error, txOp, txPath);
      }

      return { userData: resolvedUserData, settingsData: resolvedSettingsData };
    };

    let userData: Record<string, unknown>;
    let settingsData: Record<string, unknown>;
    try {
      const first = await executeBootstrapTx();
      userData = first.userData;
      settingsData = first.settingsData;
    } catch (firstErr) {
      if (
        firstErr &&
        typeof firstErr === 'object' &&
        '__bootstrapRetryable' in firstErr
      ) {
        // Force-refresh ID token once to eliminate post-signInWithPopup token handoff races
        try {
          await firebaseUser.getIdToken(true);
        } catch {
          // Ignore refresh error and let retry report real Firestore status
        }
        await new Promise((resolve) => setTimeout(resolve, 350));
        try {
          const second = await executeBootstrapTx();
          userData = second.userData;
          settingsData = second.settingsData;
        } catch (secondErr) {
          if (
            secondErr &&
            typeof secondErr === 'object' &&
            '__txOp' in secondErr &&
            '__txPath' in secondErr
          ) {
            const meta = secondErr as {
              __txOp: OperationType;
              __txPath: string;
              __cause?: unknown;
            };
            handleFirestoreError(meta.__cause ?? secondErr, meta.__txOp, meta.__txPath);
          }
          throw secondErr;
        }
      } else {
        throw firstErr;
      }
    }

    const user = mapUserDocToProfile(
      uid,
      userData,
      String(settingsData.email || safeEmail),
      firebaseUser.emailVerified
    );
    const settings: UserSettings = {
      userId: uid,
      theme: (settingsData.theme as ThemePreference) || 'light',
      notificationPreferences: {
        ...DEFAULT_NOTIFICATIONS,
        ...((settingsData.notificationPreferences as Partial<NotificationPreferences>) || {}),
      },
      privacyPreferences: {
        ...DEFAULT_PRIVACY,
        ...((settingsData.privacyPreferences as Partial<PrivacyPreferences>) || {}),
      },
    };

    return { user, settings };
  })();

  inflightBootstraps.set(uid, run);
  try {
    return await run;
  } finally {
    if (inflightBootstraps.get(uid) === run) {
      inflightBootstraps.delete(uid);
    }
  }
}

export async function updatePresence(uid: string, isOnline: boolean): Promise<void> {
  if (!auth.currentUser || auth.currentUser.uid !== uid) return;
  const userPath = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      isOnline,
      lastSeenAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Presence heartbeats are best-effort during tab unload/signout
  }
  void userPath;
}

export async function updateUserProfile(
  uid: string,
  current: UserProfile,
  patch: {
    displayName: string;
    username: string;
    bio: string;
    avatarUrl: string | null;
    onboardingCompleted?: boolean;
  }
): Promise<UserProfile> {
  const displayName = clampStr(patch.displayName, BLUEPRINT_LIMITS.DISPLAY_NAME_MAX);
  const username = patch.username.trim().toLowerCase();
  const bio = clampStr(patch.bio, BLUEPRINT_LIMITS.BIO_MAX);
  const avatarUrl = clampStr(patch.avatarUrl, BLUEPRINT_LIMITS.AVATAR_URL_MAX);

  if (displayName.length < 2) {
    throw new Error('Display name must be at least 2 characters.');
  }
  if (!BLUEPRINT_LIMITS.USERNAME_REGEX.test(username)) {
    throw new Error('Username must be 3-24 lowercase letters, numbers, or underscores.');
  }
  if (!isSafeAvatarUrl(avatarUrl)) {
    throw new Error('Profile photo format or size is invalid. Please choose another image.');
  }

  const path = `users/${uid}`;
  try {
    const updatePayload: Record<string, unknown> = {
      displayName,
      username,
      bio,
      avatarUrl,
      updatedAt: serverTimestamp(),
    };
    if (typeof patch.onboardingCompleted === 'boolean') {
      updatePayload.onboardingCompleted = patch.onboardingCompleted;
    }
    await updateDoc(doc(db, 'users', uid), updatePayload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }

  // Best-effort propagation of updated identity & profile picture to all active conversation memberships
  try {
    const indexSnap = await getDocs(collection(db, 'users', uid, 'conversations'));
    if (!indexSnap.empty) {
      const convIds = indexSnap.docs.map((d) => d.id);
      for (let i = 0; i < convIds.length; i += 400) {
        const chunk = convIds.slice(i, i + 400);
        const batch = writeBatch(db);
        for (const cid of chunk) {
          batch.update(doc(db, 'conversations', cid, 'members', uid), {
            displayName,
            username,
            avatarUrl,
          });
        }
        await batch.commit().catch(() => undefined);
      }
    }
  } catch {
    // Non-blocking sync; live /users/{uid} subscriptions also update immediately
  }

  invalidateCachedUserProfile(uid);

  return {
    ...current,
    displayName,
    username,
    bio,
    avatarUrl: avatarUrl || null,
    onboardingCompleted: patch.onboardingCompleted ?? current.onboardingCompleted,
  };
}

export async function updateUserSettings(
  uid: string,
  current: UserSettings,
  patch: Partial<Omit<UserSettings, 'userId'>>
): Promise<UserSettings> {
  const next: UserSettings = {
    userId: uid,
    theme: patch.theme ?? current.theme,
    notificationPreferences: {
      ...current.notificationPreferences,
      ...(patch.notificationPreferences || {}),
    },
    privacyPreferences: {
      ...current.privacyPreferences,
      ...(patch.privacyPreferences || {}),
    },
  };

  const batch = writeBatch(db);
  const settingsRef = doc(db, 'users', uid, 'private', 'settings');
  batch.update(settingsRef, {
    theme: next.theme,
    notificationPreferences: next.notificationPreferences,
    privacyPreferences: next.privacyPreferences,
    updatedAt: serverTimestamp(),
  });

  if (patch.privacyPreferences) {
    batch.update(doc(db, 'users', uid), {
      discoverableByUsername: next.privacyPreferences.discoverableByUsername,
      showOnline: next.privacyPreferences.showOnline,
      showLastSeen: next.privacyPreferences.showLastSeen,
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${uid}/private/settings`);
  }

  invalidateCachedUserProfile(uid);

  return next;
}

export async function searchUsersByUsername(
  searchQuery: string,
  currentUid: string,
  contactIds: Set<string>,
  blockedIds: Set<string>
): Promise<PublicProfile[]> {
  const normalized = searchQuery.trim().toLowerCase().replace(/^@/, '');
  if (normalized.length < 2) return [];

  const path = 'users';
  try {
    const q = query(
      collection(db, 'users'),
      where('discoverableByUsername', '==', true),
      limit(60)
    );
    const snap = await getDocs(q);
    const matches: PublicProfile[] = [];

    for (const d of snap.docs) {
      if (d.id === currentUid) continue;
      const data = d.data() as Record<string, unknown>;
      const uname = String(data.username || '').toLowerCase();
      const dname = String(data.displayName || '').toLowerCase();
      if (uname.includes(normalized) || dname.includes(normalized)) {
        matches.push(
          mapUserDocToPublicProfile(d.id, data, {
            isContact: contactIds.has(d.id),
            isBlocked: blockedIds.has(d.id),
          })
        );
      }
    }

    return matches.slice(0, 20);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function listDiscoverableUsers(
  currentUid: string,
  contactIds: Set<string>,
  blockedIds: Set<string>,
  maxResults = 40
): Promise<PublicProfile[]> {
  const path = 'users';
  try {
    const q = query(
      collection(db, 'users'),
      where('discoverableByUsername', '==', true),
      limit(Math.min(Math.max(maxResults + 1, 10), 80))
    );
    const snap = await getDocs(q);
    const users: PublicProfile[] = [];
    for (const d of snap.docs) {
      if (d.id === currentUid) continue;
      if (blockedIds.has(d.id)) continue;
      const data = d.data() as Record<string, unknown>;
      if (data.isSuspended === true) continue;
      users.push(
        mapUserDocToPublicProfile(d.id, data, {
          isContact: contactIds.has(d.id),
          isBlocked: false,
        })
      );
      if (users.length >= maxResults) break;
    }
    return users;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export function subscribeContactIds(
  uid: string,
  onChange: (contactIds: Set<string>) => void
): Unsubscribe {
  const path = `users/${uid}/contacts`;
  return onSnapshot(
    collection(db, 'users', uid, 'contacts'),
    (snap) => {
      const next = new Set<string>();
      for (const d of snap.docs) {
        next.add(d.id);
      }
      onChange(next);
    },
    (error) => {
      if (!auth.currentUser) return;
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export function subscribeContacts(
  uid: string,
  onChange: (contacts: PublicProfile[]) => void
): Unsubscribe {
  const path = `users/${uid}/contacts`;
  return onSnapshot(
    collection(db, 'users', uid, 'contacts'),
    async (snap) => {
      try {
        const profiles = await Promise.all(
          snap.docs.map(async (d) => {
            const raw = await getCachedUserProfileRaw(d.id);
            if (!raw) {
              // Self-heal stale contact pointing to an admin-deleted user
              void deleteDoc(doc(db, 'users', uid, 'contacts', d.id)).catch(() => undefined);
              return null;
            }
            return mapUserDocToPublicProfile(d.id, raw, { isContact: true });
          })
        );
        onChange(profiles.filter((p): p is PublicProfile => p !== null));
      } catch (error) {
        if (!auth.currentUser) return;
        handleFirestoreError(error, OperationType.GET, path);
      }
    },
    (error) => {
      if (!auth.currentUser) return;
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export async function toggleContact(
  uid: string,
  contactUserId: string,
  add: boolean
): Promise<void> {
  if (!uid || !contactUserId || uid === contactUserId) return;
  const path = `users/${uid}/contacts/${contactUserId}`;
  const ref = doc(db, 'users', uid, 'contacts', contactUserId);
  try {
    if (add) {
      const existing = await getDoc(ref);
      if (existing.exists()) return;
      await setDoc(ref, {
        ownerId: uid,
        contactUserId,
        createdAt: serverTimestamp(),
      });
    } else {
      await deleteDoc(ref);
    }
  } catch (error) {
    handleFirestoreError(error, add ? OperationType.CREATE : OperationType.DELETE, path);
  }
}

/**
 * Quietly saves `contactUserId` into `uid`'s Contacts subcollection if not
 * already present. Respects Firestore's `allow update: if false` and
 * `exists(/users/{contactUserId})` rules without disrupting chat UX.
 */
export async function ensureContact(
  uid: string,
  contactUserId: string
): Promise<boolean> {
  if (!uid || !contactUserId || uid === contactUserId) return false;
  if (!auth.currentUser || auth.currentUser.uid !== uid) return false;
  const ref = doc(db, 'users', uid, 'contacts', contactUserId);
  try {
    const existing = await getDoc(ref);
    if (existing.exists()) return false;
    const targetRaw = await getCachedUserProfileRaw(contactUserId);
    if (!targetRaw) return false;
    await setDoc(ref, {
      ownerId: uid,
      contactUserId,
      createdAt: serverTimestamp(),
    });
    return true;
  } catch {
    // Non-fatal background helper — never interrupt messaging or calling flows
    return false;
  }
}

export function subscribeBlockIds(
  uid: string,
  onChange: (blockedIds: Set<string>) => void
): Unsubscribe {
  const path = `users/${uid}/blocks`;
  return onSnapshot(
    collection(db, 'users', uid, 'blocks'),
    (snap) => {
      const next = new Set<string>();
      for (const d of snap.docs) {
        next.add(d.id);
      }
      onChange(next);
    },
    (error) => {
      if (!auth.currentUser) return;
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export function subscribeBlocks(
  uid: string,
  onChange: (blocked: PublicProfile[]) => void
): Unsubscribe {
  const path = `users/${uid}/blocks`;
  return onSnapshot(
    collection(db, 'users', uid, 'blocks'),
    async (snap) => {
      try {
        const profiles = await Promise.all(
          snap.docs.map(async (d) => {
            const raw = await getCachedUserProfileRaw(d.id);
            if (!raw) {
              // Self-heal stale block entry pointing to an admin-deleted user
              void deleteDoc(doc(db, 'users', uid, 'blocks', d.id)).catch(() => undefined);
              return null;
            }
            return mapUserDocToPublicProfile(d.id, raw, { isBlocked: true });
          })
        );
        onChange(profiles.filter((p): p is PublicProfile => p !== null));
      } catch (error) {
        if (!auth.currentUser) return;
        handleFirestoreError(error, OperationType.GET, path);
      }
    },
    (error) => {
      if (!auth.currentUser) return;
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export async function toggleBlock(
  uid: string,
  blockedUserId: string,
  block: boolean
): Promise<void> {
  const path = `users/${uid}/blocks/${blockedUserId}`;
  const ref = doc(db, 'users', uid, 'blocks', blockedUserId);
  try {
    if (block) {
      await setDoc(ref, {
        blockerId: uid,
        blockedId: blockedUserId,
        createdAt: serverTimestamp(),
      });
    } else {
      await deleteDoc(ref);
    }
    peerBlockCache.invalidate(`${blockedUserId}:${uid}`);
  } catch (error) {
    handleFirestoreError(error, block ? OperationType.CREATE : OperationType.DELETE, path);
  }
}

export async function submitAbuseReport(
  reporterId: string,
  payload: { reportedUserId?: string; messageId?: string; reason: string; details?: string }
): Promise<void> {
  const reportId = crypto.randomUUID();
  const path = `reports/${reportId}`;
  try {
    await setDoc(doc(db, 'reports', reportId), {
      reporterId,
      reportedUserId: clampStr(payload.reportedUserId, BLUEPRINT_LIMITS.UID_MAX),
      messageId: clampStr(payload.messageId, BLUEPRINT_LIMITS.UID_MAX),
      reason: payload.reason,
      details: clampStr(payload.details, BLUEPRINT_LIMITS.REPORT_DETAILS_MAX),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function createOrOpenDirectConversation(
  currentUser: UserProfile,
  targetUserId: string
): Promise<string> {
  if (targetUserId === currentUser.id) {
    throw new Error('Cannot start a direct conversation with yourself.');
  }
  const sorted = [currentUser.id, targetUserId].sort();
  const conversationId = `dm_${sorted[0]}_${sorted[1]}`;
  const indexRef = doc(db, 'users', currentUser.id, 'conversations', conversationId);

  try {
    const existingIndex = await getDoc(indexRef);
    if (existingIndex.exists()) {
      return conversationId;
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, indexRef.path);
  }

  let peerSnap;
  try {
    peerSnap = await getDoc(doc(db, 'users', targetUserId));
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `users/${targetUserId}`);
  }
  if (!peerSnap.exists()) {
    throw new Error('Selected user could not be found.');
  }
  const peerData = peerSnap.data() as Record<string, unknown>;

  try {
    const [myBlock, theirBlock] = await Promise.all([
      getDoc(doc(db, 'users', currentUser.id, 'blocks', targetUserId)),
      getDoc(doc(db, 'users', targetUserId, 'blocks', currentUser.id)),
    ]);
    if (myBlock.exists() || theirBlock.exists()) {
      throw new Error('Cannot start a conversation while a block is active.');
    }
  } catch (error) {
    if (error instanceof Error && error.message.includes('block is active')) throw error;
    handleFirestoreError(error, OperationType.GET, `users/${targetUserId}/blocks/${currentUser.id}`);
  }

  const batch = writeBatch(db);
  const convRef = doc(db, 'conversations', conversationId);
  batch.set(convRef, {
    id: conversationId,
    type: 'direct',
    title: '',
    description: '',
    avatarUrl: '',
    directPairKey: sorted.join(':'),
    createdBy: currentUser.id,
    lastMessageId: '',
    lastMessagePreview: '',
    lastMessageSenderId: '',
    lastMessageSenderName: '',
    lastMessageType: 'text',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'conversations', conversationId, 'members', currentUser.id), {
    userId: currentUser.id,
    conversationId,
    displayName: clampStr(currentUser.displayName, BLUEPRINT_LIMITS.DISPLAY_NAME_MAX) || 'User',
    username: clampStr(currentUser.username, BLUEPRINT_LIMITS.USERNAME_MAX) || 'user',
    avatarUrl: sanitizeAvatarForWrite(currentUser.avatarUrl),
    role: 'member',
    joinedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'conversations', conversationId, 'members', targetUserId), {
    userId: targetUserId,
    conversationId,
    displayName: clampStr(String(peerData.displayName || 'User'), BLUEPRINT_LIMITS.DISPLAY_NAME_MAX),
    username: clampStr(String(peerData.username || 'user'), BLUEPRINT_LIMITS.USERNAME_MAX),
    avatarUrl: sanitizeAvatarForWrite(peerData.avatarUrl),
    role: 'member',
    joinedAt: serverTimestamp(),
  });

  batch.set(indexRef, {
    conversationId,
    userId: currentUser.id,
    type: 'direct',
    peerUserId: targetUserId,
    role: 'member',
    isMuted: false,
    isPinned: false,
    markedUnread: false,
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'users', targetUserId, 'conversations', conversationId), {
    conversationId,
    userId: targetUserId,
    type: 'direct',
    peerUserId: currentUser.id,
    role: 'member',
    isMuted: false,
    isPinned: false,
    markedUnread: false,
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `conversations/${conversationId}`);
  }

  return conversationId;
}

export async function createGroupConversation(
  currentUser: UserProfile,
  payload: { title: string; description: string; memberIds: string[]; avatarUrl?: string | null }
): Promise<string> {
  const title = clampStr(payload.title, BLUEPRINT_LIMITS.GROUP_TITLE_MAX);
  const description = clampStr(payload.description, BLUEPRINT_LIMITS.GROUP_DESC_MAX);
  const avatarUrl = clampStr(payload.avatarUrl, BLUEPRINT_LIMITS.AVATAR_URL_MAX);
  if (title.length < 2) {
    throw new Error('Group name must be at least 2 characters.');
  }
  if (!isSafeAvatarUrl(avatarUrl)) {
    throw new Error('Group photo format or size is invalid.');
  }

  const uniqueOtherIds = Array.from(new Set(payload.memberIds.filter((id) => id !== currentUser.id))).slice(0, 49);
  if (uniqueOtherIds.length === 0) {
    throw new Error('Select at least one participant.');
  }

  const peerProfiles = await Promise.all(
    uniqueOtherIds.map(async (uid) => {
      try {
        const [snap, myBlock, theirBlock] = await Promise.all([
          getDoc(doc(db, 'users', uid)),
          getDoc(doc(db, 'users', currentUser.id, 'blocks', uid)),
          getDoc(doc(db, 'users', uid, 'blocks', currentUser.id)),
        ]);
        if (!snap.exists()) return { status: 'missing' as const };
        if (myBlock.exists() || theirBlock.exists()) return { status: 'blocked' as const };
        return {
          status: 'ok' as const,
          uid,
          data: snap.data() as Record<string, unknown>,
        };
      } catch (error) {
        handleFirestoreError(error, OperationType.GET, `users/${uid}`);
      }
    })
  );
  const validPeers = peerProfiles.filter(
    (p): p is { status: 'ok'; uid: string; data: Record<string, unknown> } =>
      Boolean(p && p.status === 'ok')
  );
  if (validPeers.length === 0) {
    const hadBlocked = peerProfiles.some((p) => p?.status === 'blocked');
    throw new Error(
      hadBlocked
        ? 'Selected participants cannot be added because a block is active.'
        : 'Selected participants could not be found.'
    );
  }

  const conversationId = `grp_${crypto.randomUUID().replace(/-/g, '')}`;
  const batch = writeBatch(db);

  batch.set(doc(db, 'conversations', conversationId), {
    id: conversationId,
    type: 'group',
    title,
    description,
    avatarUrl,
    directPairKey: '',
    createdBy: currentUser.id,
    lastMessageId: '',
    lastMessagePreview: '',
    lastMessageSenderId: '',
    lastMessageSenderName: '',
    lastMessageType: 'text',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'conversations', conversationId, 'members', currentUser.id), {
    userId: currentUser.id,
    conversationId,
    displayName: clampStr(currentUser.displayName, BLUEPRINT_LIMITS.DISPLAY_NAME_MAX) || 'User',
    username: clampStr(currentUser.username, BLUEPRINT_LIMITS.USERNAME_MAX) || 'user',
    avatarUrl: sanitizeAvatarForWrite(currentUser.avatarUrl),
    role: 'owner',
    joinedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'users', currentUser.id, 'conversations', conversationId), {
    conversationId,
    userId: currentUser.id,
    type: 'group',
    peerUserId: '',
    role: 'owner',
    isMuted: false,
    isPinned: false,
    markedUnread: false,
    updatedAt: serverTimestamp(),
  });

  for (const peer of validPeers) {
    batch.set(doc(db, 'conversations', conversationId, 'members', peer.uid), {
      userId: peer.uid,
      conversationId,
      displayName: clampStr(String(peer.data.displayName || 'User'), BLUEPRINT_LIMITS.DISPLAY_NAME_MAX),
      username: clampStr(String(peer.data.username || 'user'), BLUEPRINT_LIMITS.USERNAME_MAX),
      avatarUrl: sanitizeAvatarForWrite(peer.data.avatarUrl),
      role: 'member',
      joinedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'users', peer.uid, 'conversations', conversationId), {
      conversationId,
      userId: peer.uid,
      type: 'group',
      peerUserId: '',
      role: 'member',
      isMuted: false,
      isPinned: false,
      markedUnread: false,
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `conversations/${conversationId}`);
  }

  return conversationId;
}

export interface ConversationSubscriptionResult {
  conversations: ConversationSummary[];
  clearedBeforeByConv: Record<string, string | null>;
}

export function subscribeUserConversations(
  currentUid: string,
  contactIdsRef: { current: Set<string> },
  blockedIdsRef: { current: Set<string> },
  onChange: (result: ConversationSubscriptionResult) => void
): Unsubscribe {
  const indexDocs = new Map<string, Record<string, unknown>>();
  const convDocs = new Map<string, Record<string, unknown>>();
  const convPending = new Map<string, boolean>();
  const memberDocs = new Map<string, ConversationMemberItem[]>();
  const memberDeliveredMap = new Map<string, Map<string, string | null>>();
  const peerProfiles = new Map<string, Record<string, unknown>>();
  const missingPeerProfiles = new Set<string>();
  const cleanedOrphanConvIds = new Set<string>();
  const peerBlockedMe = new Map<string, boolean>();

  const convUnsubs = new Map<string, Unsubscribe>();
  const requestedProfiles = new Set<string>();
  const requestedBlockChecks = new Set<string>();

  let disposed = false;
  let emitScheduled = false;

  const emitNow = () => {
    emitScheduled = false;
    if (disposed) return;

    const list: ConversationSummary[] = [];
    const clearedBeforeByConv: Record<string, string | null> = {};

    for (const [cid, idx] of indexDocs.entries()) {
      const conv = convDocs.get(cid);
      if (!conv) continue;
      const rawMembers = liveMembersCache.get(cid) ?? memberDocs.get(cid) ?? [];
      const type = (idx.type as 'direct' | 'group') || (conv.type as 'direct' | 'group') || 'direct';
      const members: ConversationMemberItem[] = rawMembers.map((m) => {
        const liveRaw = userProfileCache.get(m.userId) ?? peerProfiles.get(m.userId);
        const groupNickname = type === 'group' ? m.groupNickname ?? null : null;
        if (!liveRaw) {
          const profileDisplayName = m.profileDisplayName || m.displayName;
          return {
            ...m,
            profileDisplayName,
            groupNickname,
            displayName: resolveMemberDisplayName(
              { groupNickname, profileDisplayName, displayName: m.displayName },
              type
            ),
          };
        }
        const showOnline = liveRaw.showOnline !== false;
        const showLastSeen = liveRaw.showLastSeen !== false;
        const profileDisplayName = String(
          liveRaw.displayName || m.profileDisplayName || m.displayName
        );
        const rawLastSeen = toOptionalIso(liveRaw.lastSeenAt);
        const rawOnline = Boolean(liveRaw.isOnline);
        return {
          ...m,
          profileDisplayName,
          groupNickname,
          displayName: resolveMemberDisplayName(
            { groupNickname, profileDisplayName, displayName: m.displayName },
            type
          ),
          username: String(liveRaw.username || m.username),
          avatarUrl: liveRaw.avatarUrl ? String(liveRaw.avatarUrl) : null,
          bio: String(liveRaw.bio || m.bio),
          lastSeenAt: showLastSeen ? rawLastSeen : null,
          isOnline:
            m.userId === currentUid
              ? true
              : isUserEffectivelyOnline({
                  isOnline: rawOnline,
                  lastSeenAt: rawLastSeen,
                  showOnline,
                }),
          presenceExpiresAt:
            m.userId === currentUid
              ? null
              : showOnline
                ? computePresenceExpiresAt(rawOnline, rawLastSeen)
                : null,
        };
      });
      const deliveredByMember = liveDeliveredCache.get(cid) ?? memberDeliveredMap.get(cid);
      let peerUserId = String(idx.peerUserId || '');
      if (type === 'direct' && !peerUserId) {
        const directParticipants = extractDirectParticipantUids({
          conversationId: cid,
          directPairKey: String(conv.directPairKey || ''),
        });
        const derivedPeer = directParticipants.find((uid) => uid !== currentUid);
        if (derivedPeer) {
          peerUserId = derivedPeer;
          ensureCachedUserProfile(derivedPeer, true);
        }
      }

      if (
        shouldHideDirectConversationForMissingPeer({
          type,
          peerUserId,
          missingPeerIds: missingPeerProfiles,
        })
      ) {
        if (!cleanedOrphanConvIds.has(cid)) {
          cleanedOrphanConvIds.add(cid);
          void deleteDoc(doc(db, 'users', currentUid, 'conversations', cid)).catch(
            () => undefined
          );
        }
        continue;
      }

      let peerUser: PublicProfile | null = null;
      if (type === 'direct' && peerUserId) {
        const peerRaw = userProfileCache.get(peerUserId) ?? peerProfiles.get(peerUserId);
        const memberFallback = members.find((m) => m.userId === peerUserId);
        const blockedByMe = blockedIdsRef.current.has(peerUserId);
        const blockedByPeer = peerBlockedMe.get(peerUserId) ?? false;
        if (peerRaw) {
          peerUser = mapUserDocToPublicProfile(peerUserId, peerRaw, {
            isContact: contactIdsRef.current.has(peerUserId),
            isBlocked: blockedByMe || blockedByPeer,
          });
        } else if (memberFallback) {
          peerUser = {
            id: peerUserId,
            username: memberFallback.username,
            displayName: memberFallback.profileDisplayName || memberFallback.displayName,
            avatarUrl: memberFallback.avatarUrl,
            bio: memberFallback.bio,
            lastSeenAt: memberFallback.lastSeenAt,
            isOnline: memberFallback.isOnline,
            isContact: contactIdsRef.current.has(peerUserId),
            isBlocked: blockedByMe || blockedByPeer,
          };
        }
      }

      const lastMessageId = String(conv.lastMessageId || '');
      const lastMessageAt = toOptionalIso(conv.lastMessageAt);
      const lastMessageCreatedAt = lastMessageAt || toIso(conv.updatedAt);
      const lastSenderId = String(conv.lastMessageSenderId || '');
      const lastStatus =
        lastMessageId && lastSenderId === currentUid
          ? computeSidebarLastMessageStatus(
              currentUid,
              lastMessageCreatedAt,
              members.map((m) => ({
                userId: m.userId,
                lastReadAt: m.lastReadAt,
                lastDeliveredAt: deliveredByMember?.get(m.userId) ?? null,
              })),
              Boolean(convPending.get(cid))
            )
          : ('sent' as const);

      const resolvedLastSenderName =
        type === 'group' && lastSenderId
          ? members.find((m) => m.userId === lastSenderId)?.displayName ||
            String(conv.lastMessageSenderName || 'User')
          : String(conv.lastMessageSenderName || 'User');

      const lastMessage = lastMessageId
        ? {
            id: lastMessageId,
            senderId: lastSenderId,
            senderName: resolvedLastSenderName,
            messageType: (conv.lastMessageType as MessageType) || 'text',
            body: String(conv.lastMessagePreview || ''),
            createdAt: lastMessageCreatedAt,
            deletedAt: null,
            status: lastStatus,
          }
        : null;

      const lastReadAt = toOptionalIso(idx.lastReadAt);
      const markedUnread = Boolean(idx.markedUnread);
      const clearedBefore = toOptionalIso(idx.clearedBefore);
      clearedBeforeByConv[cid] = clearedBefore;

      let unreadCount = 0;
      if (markedUnread) {
        unreadCount = 1;
      } else if (lastMessage && lastMessage.senderId !== currentUid) {
        if (!lastReadAt || new Date(lastMessage.createdAt).getTime() > new Date(lastReadAt).getTime()) {
          if (!clearedBefore || new Date(lastMessage.createdAt).getTime() > new Date(clearedBefore).getTime()) {
            unreadCount = 1;
          }
        }
      }

      const title =
        type === 'group'
          ? String(conv.title || 'Untitled Group')
          : peerUser?.displayName || 'Direct Message';

      const avatarUrl =
        type === 'group'
          ? conv.avatarUrl
            ? String(conv.avatarUrl)
            : null
          : peerUser?.avatarUrl ?? null;

      const myMember = members.find((m) => m.userId === currentUid);

      list.push({
        id: cid,
        type,
        title,
        description: String(conv.description || ''),
        avatarUrl,
        createdBy: conv.createdBy ? String(conv.createdBy) : null,
        createdAt: toIso(conv.createdAt),
        updatedAt: toIso(conv.updatedAt),
        myRole: myMember?.role || (idx.role as MemberRole) || 'member',
        isMuted: Boolean(idx.isMuted),
        isPinned: Boolean(idx.isPinned),
        markedUnread,
        unreadCount,
        lastReadAt,
        peerUser,
        members,
        lastMessage,
      });
    }

    list.sort((a, b) => {
      if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
      const aTime = new Date(a.lastMessage?.createdAt || a.updatedAt).getTime();
      const bTime = new Date(b.lastMessage?.createdAt || b.updatedAt).getTime();
      return bTime - aTime;
    });

    onChange({ conversations: list, clearedBeforeByConv });
  };

  const emit = () => {
    if (disposed || emitScheduled) return;
    emitScheduled = true;
    queueMicrotask(emitNow);
  };

  const ensureCachedUserProfile = (targetUid: string, checkBlock: boolean) => {
    if (!targetUid || targetUid === currentUid) return;

    const cachedRaw = userProfileCache.get(targetUid);
    if (cachedRaw !== undefined) {
      if (cachedRaw) {
        missingPeerProfiles.delete(targetUid);
        peerProfiles.set(targetUid, cachedRaw);
      } else {
        peerProfiles.delete(targetUid);
        missingPeerProfiles.add(targetUid);
      }
    } else if (!requestedProfiles.has(targetUid)) {
      requestedProfiles.add(targetUid);
      void getCachedUserProfileRaw(targetUid)
        .then((raw) => {
          if (disposed) return;
          if (raw) {
            missingPeerProfiles.delete(targetUid);
            peerProfiles.set(targetUid, raw);
          } else {
            peerProfiles.delete(targetUid);
            missingPeerProfiles.add(targetUid);
          }
          emit();
        })
        .catch(() => {
          requestedProfiles.delete(targetUid);
        });
    }

    if (checkBlock && !requestedBlockChecks.has(targetUid)) {
      requestedBlockChecks.add(targetUid);
      void getCachedPeerBlockedMe(targetUid, currentUid)
        .then((isBlocked) => {
          if (disposed) return;
          peerBlockedMe.set(targetUid, isBlocked);
          emit();
        })
        .catch(() => undefined);
    }
  };

  // Lazy sidebar loading: NEVER fetch /conversations/{cid}/members for background chats
  // on initial load. Sidebar renders directly from /conversations/{cid} metadata + cached
  // direct peer profiles; members are loaded only when a conversation is opened.
  const ensureConversationListeners = (cid: string, peerUserId: string) => {
    if (!convUnsubs.has(cid)) {
      const cPath = `conversations/${cid}`;
      convUnsubs.set(
        cid,
        onSnapshot(
          doc(db, 'conversations', cid),
          { includeMetadataChanges: true },
          (snap) => {
            if (snap.exists()) {
              const convData = snap.data({ serverTimestamps: 'estimate' }) as Record<
                string,
                unknown
              >;
              convDocs.set(cid, convData);
              convPending.set(cid, snap.metadata.hasPendingWrites);
              emit();
            } else {
              // Conversation was deleted (e.g., admin purged user/group) — remove immediately
              convDocs.delete(cid);
              convPending.delete(cid);
              if (!cleanedOrphanConvIds.has(cid)) {
                cleanedOrphanConvIds.add(cid);
                void deleteDoc(doc(db, 'users', currentUid, 'conversations', cid)).catch(
                  () => undefined
                );
              }
              emit();
            }
          },
          (error) => {
            if (!auth.currentUser) return;
            if (isPermissionDeniedError(error)) {
              convDocs.delete(cid);
              convPending.delete(cid);
              emit();
              return;
            }
            handleFirestoreError(error, OperationType.GET, cPath);
          }
        )
      );
    }

    if (peerUserId) {
      ensureCachedUserProfile(peerUserId, true);
    }
  };

  const indexPath = `users/${currentUid}/conversations`;
  const unsubIndex = onSnapshot(
    collection(db, 'users', currentUid, 'conversations'),
    (snap) => {
      const activeIds = new Set<string>();
      for (const d of snap.docs) {
        const data = d.data({ serverTimestamps: 'estimate' }) as Record<string, unknown>;
        indexDocs.set(d.id, data);
        activeIds.add(d.id);
        ensureConversationListeners(d.id, String(data.peerUserId || ''));
      }

      for (const existingId of Array.from(indexDocs.keys())) {
        if (!activeIds.has(existingId)) {
          indexDocs.delete(existingId);
          convDocs.delete(existingId);
          convPending.delete(existingId);
          memberDocs.delete(existingId);
          memberDeliveredMap.delete(existingId);
          convUnsubs.get(existingId)?.();
          convUnsubs.delete(existingId);
        }
      }
      emit();
    },
    (error) => {
      if (!auth.currentUser) return;
      handleFirestoreError(error, OperationType.LIST, indexPath);
    }
  );

  return () => {
    disposed = true;
    unsubIndex();
    for (const u of convUnsubs.values()) u();
  };
}

export function subscribeConversationMessages(
  conversationId: string,
  currentUid: string,
  clearedBefore: string | null,
  messageLimit: number,
  onChange: (messages: MessageItem[], hasMore: boolean) => void,
  onMembersChange?: (members: ConversationMemberItem[]) => void,
  conversationType: 'direct' | 'group' = 'direct'
): Unsubscribe {
  let rawMessageDocs: Array<{ id: string; data: Record<string, unknown>; pending: boolean }> = [];
  let rawReactions: Array<Record<string, unknown>> = [];
  let memberDocs: Array<{ id: string; data: Record<string, unknown> }> = [];

  const emit = () => {
    const clearedMs = clearedBefore ? new Date(clearedBefore).getTime() : 0;

    // Group reactions by messageId -> emoji -> userIds
    const reactionsByMsg = new Map<string, Map<string, Set<string>>>();
    for (const r of rawReactions) {
      const msgId = String(r.messageId || '');
      const emoji = String(r.emoji || '');
      const uid = String(r.userId || '');
      if (!msgId || !emoji || !uid) continue;
      if (!reactionsByMsg.has(msgId)) reactionsByMsg.set(msgId, new Map());
      const byEmoji = reactionsByMsg.get(msgId)!;
      if (!byEmoji.has(emoji)) byEmoji.set(emoji, new Set());
      byEmoji.get(emoji)!.add(uid);
    }

    const otherMembers = memberDocs.filter((m) => m.id !== currentUid);

    const chronological = [...rawMessageDocs]
      .reverse()
      .map((entry): MessageItem | null => {
        const d = entry.data;
        const createdAt = toIso(d.createdAt);
        if (clearedMs > 0 && new Date(createdAt).getTime() <= clearedMs) {
          return null;
        }

        const msgEmojiMap = reactionsByMsg.get(entry.id);
        const reactions: MessageReactionSummary[] = msgEmojiMap
          ? Array.from(msgEmojiMap.entries()).map(([emoji, users]) => ({
              emoji,
              count: users.size,
              reactedByMe: users.has(currentUid),
              userIds: Array.from(users),
            }))
          : [];

        const senderId = String(d.senderId || '');
        const msgCreatedMs = new Date(createdAt).getTime();

        const receipts: MessageReceiptItem[] = memberDocs
          .filter((m) => m.id !== senderId)
          .map((m) => {
            const readAt = toOptionalIso(m.data.lastReadAt);
            const delivAt = toOptionalIso(m.data.lastDeliveredAt);
            const readMatch = readAt && new Date(readAt).getTime() >= msgCreatedMs ? readAt : null;
            const delivMatch =
              readMatch || (delivAt && new Date(delivAt).getTime() >= msgCreatedMs ? delivAt : null);
            return {
              userId: m.id,
              displayName: String(m.data.displayName || 'User'),
              username: String(m.data.username || 'user'),
              avatarUrl: m.data.avatarUrl ? String(m.data.avatarUrl) : null,
              deliveredAt: delivMatch,
              readAt: readMatch,
            };
          });

        const status = computeMessageDeliveryStatus(
          senderId,
          receipts,
          Math.max(1, otherMembers.length),
          entry.pending,
          false
        );

        const rawReply = d.replyToPreview as Record<string, unknown> | undefined;
        const replyTo: ReplyPreview | null = rawReply
          ? {
              id: String(rawReply.id || d.replyToId || ''),
              senderId: String(rawReply.senderId || ''),
              senderName: String(rawReply.senderName || 'User'),
              body: String(rawReply.body || ''),
              messageType: (rawReply.messageType as MessageType) || 'text',
              deletedAt: rawReply.deletedAt ? String(rawReply.deletedAt) : null,
            }
          : null;

        const attachmentsRaw = Array.isArray(d.attachments) ? d.attachments : [];
        const attachments: AttachmentItem[] = attachmentsRaw.map((a) => {
          const att = a as Record<string, unknown>;
          return {
            id: String(att.id || ''),
            messageId: entry.id,
            fileName: String(att.fileName || 'file'),
            mimeType: String(att.mimeType || 'application/octet-stream'),
            fileSize: Number(att.fileSize || 0),
            durationMs: typeof att.durationMs === 'number' ? att.durationMs : null,
            url: String(att.url || ''),
          };
        });

        const memberInfo = memberDocs.find((m) => m.id === senderId)?.data;
        const resolvedSenderName = String((memberInfo?.displayName ?? d.senderName) || 'User');
        const resolvedSenderUsername = String((memberInfo?.username ?? d.senderUsername) || 'user');
        const resolvedSenderAvatar =
          memberInfo && typeof memberInfo.avatarUrl === 'string' && memberInfo.avatarUrl
            ? memberInfo.avatarUrl
            : d.senderAvatarUrl
              ? String(d.senderAvatarUrl)
              : null;

        return {
          id: entry.id,
          conversationId,
          senderId,
          senderName: resolvedSenderName,
          senderUsername: resolvedSenderUsername,
          senderAvatarUrl: resolvedSenderAvatar,
          clientMessageId: String(d.clientMessageId || entry.id),
          messageType: (d.messageType as MessageType) || 'text',
          body: String(d.body || ''),
          replyToId: d.replyToId ? String(d.replyToId) : null,
          replyTo,
          forwardedFromId: d.forwardedFromId ? String(d.forwardedFromId) : null,
          attachments,
          reactions,
          receipts,
          status,
          createdAt,
          editedAt: toOptionalIso(d.editedAt),
          deletedAt: toOptionalIso(d.deletedAt),
        };
      })
      .filter((m): m is MessageItem => m !== null);

    onChange(chronological, rawMessageDocs.length >= messageLimit);
  };

  const msgPath = `conversations/${conversationId}/messages`;
  const msgQuery = query(
    collection(db, 'conversations', conversationId, 'messages'),
    orderBy('createdAt', 'desc'),
    limit(messageLimit)
  );

  let disposed = false;
  let emitScheduled = false;
  const scheduleEmit = () => {
    if (disposed || emitScheduled) return;
    emitScheduled = true;
    queueMicrotask(() => {
      emitScheduled = false;
      if (!disposed) emit();
    });
  };

  const unsubMsgs = onSnapshot(
    msgQuery,
    { includeMetadataChanges: true },
    (snap) => {
      rawMessageDocs = snap.docs.map((d) => ({
        id: d.id,
        data: d.data({ serverTimestamps: 'estimate' }) as Record<string, unknown>,
        pending: d.metadata.hasPendingWrites,
      }));
      scheduleEmit();
    },
    (error) => {
      if (!auth.currentUser || isPermissionDeniedError(error)) return;
      handleFirestoreError(error, OperationType.LIST, msgPath);
    }
  );

  const reactPath = `conversations/${conversationId}/reactions`;
  const reactQuery = query(
    collection(db, 'conversations', conversationId, 'reactions'),
    limit(80)
  );
  const unsubReact = onSnapshot(
    reactQuery,
    (snap) => {
      rawReactions = snap.docs.map((d) => d.data({ serverTimestamps: 'estimate' }) as Record<string, unknown>);
      scheduleEmit();
    },
    (error) => {
      if (!auth.currentUser || isPermissionDeniedError(error)) return;
      handleFirestoreError(error, OperationType.LIST, reactPath);
    }
  );

  let unsubMembers: Unsubscribe = () => undefined;

  if (shouldSubscribeLiveMembers(conversationType)) {
    // Direct chats (2 docs): live member listener preserves instant 1-on-1 blue ticks
    const memPath = `conversations/${conversationId}/members`;
    unsubMembers = onSnapshot(
      collection(db, 'conversations', conversationId, 'members'),
      (snap) => {
        memberDocs = snap.docs.map((d) => ({
          id: d.id,
          data: d.data({ serverTimestamps: 'estimate' }) as Record<string, unknown>,
        }));
        const { items: mappedMembers, deliveredMap } = mapRawMemberDocsToItems(
          memberDocs,
          currentUid
        );
        liveMembersCache.set(conversationId, mappedMembers);
        liveDeliveredCache.set(conversationId, deliveredMap);
        if (onMembersChange) {
          onMembersChange(mappedMembers);
        }
        scheduleEmit();
      },
      (error) => {
        if (!auth.currentUser || isPermissionDeniedError(error)) return;
        handleFirestoreError(error, OperationType.LIST, memPath);
      }
    );
  } else {
    // Group chats: load members once via 10-min TTL cache (eliminates N^2 member fan-out reads)
    void refreshConversationMembers(conversationId, currentUid)
      .then((mappedMembers) => {
        if (disposed) return;
        memberDocs = mappedMembers.map((m) => ({
          id: m.userId,
          data: {
            displayName: m.displayName,
            username: m.username,
            avatarUrl: m.avatarUrl ?? '',
            role: m.role,
            groupNickname: m.groupNickname ?? '',
          },
        }));
        if (onMembersChange) {
          onMembersChange(mappedMembers);
        }
        scheduleEmit();
      })
      .catch(() => undefined);
  }

  return () => {
    disposed = true;
    unsubMsgs();
    unsubReact();
    unsubMembers();
  };
}

export async function sendMessage(
  conversationId: string,
  sender: UserProfile,
  payload: {
    clientMessageId: string;
    messageType: MessageType;
    body: string;
    replyTo: MessageItem | null;
    attachments: AttachmentItem[];
    forwardedFromId?: string | null;
    senderNameOverride?: string | null;
  }
): Promise<string> {
  const messageId = crypto.randomUUID();
  const body = clampStr(payload.body, BLUEPRINT_LIMITS.MESSAGE_BODY_MAX);
  const boundedAttachments = payload.attachments.slice(0, BLUEPRINT_LIMITS.ATTACHMENTS_MAX).map((a) => ({
    id: a.id,
    fileName: a.fileName,
    mimeType: a.mimeType,
    fileSize: Number(a.fileSize || 0),
    durationMs: typeof a.durationMs === 'number' ? a.durationMs : null,
    url: a.url,
  }));

  if (!body && boundedAttachments.length === 0) {
    throw new Error('Message text or attachment is required.');
  }

  const senderName =
    clampStr(payload.senderNameOverride || sender.displayName, BLUEPRINT_LIMITS.DISPLAY_NAME_MAX) ||
    'User';
  const senderUsername = clampStr(sender.username, BLUEPRINT_LIMITS.USERNAME_MAX) || 'user';
  const senderAvatarUrl = compactAvatarUrlForMessage(sender.avatarUrl);

  const docData: Record<string, unknown> = {
    id: messageId,
    conversationId,
    senderId: sender.id,
    senderName,
    senderUsername,
    senderAvatarUrl,
    clientMessageId: clampStr(payload.clientMessageId, 128),
    messageType: payload.messageType,
    body,
    replyToId: payload.replyTo?.id ?? '',
    forwardedFromId: payload.forwardedFromId ?? '',
    attachments: boundedAttachments,
    createdAt: serverTimestamp(),
  };

  if (payload.replyTo) {
    docData.replyToPreview = {
      id: payload.replyTo.id,
      senderId: payload.replyTo.senderId,
      senderName: clampStr(payload.replyTo.senderName, BLUEPRINT_LIMITS.DISPLAY_NAME_MAX),
      body: clampStr(payload.replyTo.body, 160),
      messageType: payload.replyTo.messageType,
      deletedAt: payload.replyTo.deletedAt,
    };
  }

  const previewText =
    body ||
    (payload.messageType === 'image'
      ? 'Photo'
      : payload.messageType === 'audio'
        ? 'Voice note'
        : 'Attachment');

  const batch = writeBatch(db);
  batch.set(doc(db, 'conversations', conversationId, 'messages', messageId), docData);
  batch.update(doc(db, 'conversations', conversationId), {
    lastMessageId: messageId,
    lastMessagePreview: clampStr(previewText, BLUEPRINT_LIMITS.MESSAGE_PREVIEW_MAX),
    lastMessageSenderId: sender.id,
    lastMessageSenderName: senderName,
    lastMessageType: payload.messageType,
    lastMessageAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.CREATE,
      `conversations/${conversationId}/messages/${messageId}`
    );
  }

  return messageId;
}

export async function editMessage(
  conversationId: string,
  messageId: string,
  nextBody: string
): Promise<void> {
  const body = clampStr(nextBody, BLUEPRINT_LIMITS.MESSAGE_BODY_MAX);
  if (!body) throw new Error('Message cannot be empty.');
  const path = `conversations/${conversationId}/messages/${messageId}`;
  try {
    await updateDoc(doc(db, 'conversations', conversationId, 'messages', messageId), {
      body,
      editedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function softDeleteMessage(
  conversationId: string,
  messageId: string
): Promise<void> {
  const path = `conversations/${conversationId}/messages/${messageId}`;
  try {
    await updateDoc(doc(db, 'conversations', conversationId, 'messages', messageId), {
      body: '',
      deletedAt: serverTimestamp(),
      editedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function toggleMessageReaction(
  conversationId: string,
  messageId: string,
  userId: string,
  emoji: string,
  currentlyReacted: boolean
): Promise<void> {
  const reactionId = encodeReactionDocId(messageId, userId, emoji);
  const path = `conversations/${conversationId}/reactions/${reactionId}`;
  const ref = doc(db, 'conversations', conversationId, 'reactions', reactionId);
  try {
    if (currentlyReacted) {
      await deleteDoc(ref);
    } else {
      await setDoc(ref, {
        messageId,
        userId,
        emoji: emoji.slice(0, 16),
        createdAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(
      error,
      currentlyReacted ? OperationType.DELETE : OperationType.CREATE,
      path
    );
  }
}

export async function markConversationRead(
  conversationId: string,
  userId: string,
  conversationType: 'direct' | 'group' = 'direct'
): Promise<void> {
  const batch = writeBatch(db);
  // Only write shared member read/delivered timestamps for 1-on-1 direct chats.
  // Group chats only update the user's own conversation index to prevent N^2 receipt storms.
  if (shouldWriteSharedMemberReceipt(conversationType)) {
    batch.update(doc(db, 'conversations', conversationId, 'members', userId), {
      lastDeliveredAt: serverTimestamp(),
      lastReadAt: serverTimestamp(),
    });
  }
  batch.update(doc(db, 'users', userId, 'conversations', conversationId), {
    markedUnread: false,
    lastReadAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  try {
    await batch.commit();
  } catch {
    // Best effort if conversation index is still hydrating
  }
}

export async function markConversationDelivered(
  conversationId: string,
  userId: string,
  conversationType: 'direct' | 'group' = 'direct'
): Promise<void> {
  if (!shouldWriteSharedMemberReceipt(conversationType)) {
    return;
  }
  try {
    await updateDoc(doc(db, 'conversations', conversationId, 'members', userId), {
      lastDeliveredAt: serverTimestamp(),
    });
  } catch {
    // Best effort
  }
}

export async function updateConversationPrefs(
  conversationId: string,
  userId: string,
  patch: {
    isMuted?: boolean;
    isPinned?: boolean;
    markedUnread?: boolean;
    clearHistory?: boolean;
    title?: string;
    description?: string;
    avatarUrl?: string;
  }
): Promise<void> {
  const batch = writeBatch(db);
  let hasIndexUpdate = false;
  const indexUpdate: Record<string, unknown> = { updatedAt: serverTimestamp() };

  if (typeof patch.isMuted === 'boolean') {
    indexUpdate.isMuted = patch.isMuted;
    hasIndexUpdate = true;
  }
  if (typeof patch.isPinned === 'boolean') {
    indexUpdate.isPinned = patch.isPinned;
    hasIndexUpdate = true;
  }
  if (typeof patch.markedUnread === 'boolean') {
    indexUpdate.markedUnread = patch.markedUnread;
    hasIndexUpdate = true;
  }
  if (patch.clearHistory) {
    indexUpdate.clearedBefore = serverTimestamp();
    hasIndexUpdate = true;
  }

  if (hasIndexUpdate) {
    batch.update(doc(db, 'users', userId, 'conversations', conversationId), indexUpdate);
  }

  if (
    patch.title !== undefined ||
    patch.description !== undefined ||
    patch.avatarUrl !== undefined
  ) {
    const convUpdate: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (patch.title !== undefined) {
      convUpdate.title = clampStr(patch.title, BLUEPRINT_LIMITS.GROUP_TITLE_MAX);
    }
    if (patch.description !== undefined) {
      convUpdate.description = clampStr(patch.description, BLUEPRINT_LIMITS.GROUP_DESC_MAX);
    }
    if (patch.avatarUrl !== undefined) {
      const nextAvatar = clampStr(patch.avatarUrl, BLUEPRINT_LIMITS.AVATAR_URL_MAX);
      if (!isSafeAvatarUrl(nextAvatar)) {
        throw new Error('Group photo format or size is invalid.');
      }
      convUpdate.avatarUrl = nextAvatar;
    }
    batch.update(doc(db, 'conversations', conversationId), convUpdate);
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `conversations/${conversationId}`);
  }
}

export async function manageGroupMember(
  conversationId: string,
  payload: { action: 'add' | 'remove' | 'role'; targetUserId: string; role?: 'admin' | 'member' }
): Promise<void> {
  const memberRef = doc(db, 'conversations', conversationId, 'members', payload.targetUserId);
  const indexRef = doc(db, 'users', payload.targetUserId, 'conversations', conversationId);

  if (payload.action === 'add') {
    const actorUid = auth.currentUser?.uid;
    let targetSnap;
    try {
      targetSnap = await getDoc(doc(db, 'users', payload.targetUserId));
      if (actorUid && actorUid !== payload.targetUserId) {
        const [myBlock, theirBlock] = await Promise.all([
          getDoc(doc(db, 'users', actorUid, 'blocks', payload.targetUserId)),
          getDoc(doc(db, 'users', payload.targetUserId, 'blocks', actorUid)),
        ]);
        if (myBlock.exists() || theirBlock.exists()) {
          throw new Error('Cannot add this user while a block is active.');
        }
      }
    } catch (error) {
      if (error instanceof Error && error.message.includes('block is active')) throw error;
      handleFirestoreError(error, OperationType.GET, `users/${payload.targetUserId}`);
    }
    if (!targetSnap.exists()) throw new Error('User not found.');
    const targetData = targetSnap.data() as Record<string, unknown>;

    const batch = writeBatch(db);
    batch.set(memberRef, {
      userId: payload.targetUserId,
      conversationId,
      displayName: clampStr(String(targetData.displayName || 'User'), BLUEPRINT_LIMITS.DISPLAY_NAME_MAX),
      username: clampStr(String(targetData.username || 'user'), BLUEPRINT_LIMITS.USERNAME_MAX),
      avatarUrl: sanitizeAvatarForWrite(targetData.avatarUrl),
      role: 'member',
      joinedAt: serverTimestamp(),
    });
    batch.set(indexRef, {
      conversationId,
      userId: payload.targetUserId,
      type: 'group',
      peerUserId: '',
      role: 'member',
      isMuted: false,
      isPinned: false,
      markedUnread: false,
      updatedAt: serverTimestamp(),
    });
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, memberRef.path);
    }
    return;
  }

  if (payload.action === 'role' && payload.role) {
    try {
      await updateDoc(memberRef, { role: payload.role });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, memberRef.path);
    }
    return;
  }

  if (payload.action === 'remove') {
    let nicknameKeyToRelease = '';
    try {
      const existingMemberSnap = await getDoc(memberRef);
      if (existingMemberSnap.exists()) {
        const mData = existingMemberSnap.data() as Record<string, unknown>;
        if (typeof mData.groupNicknameKey === 'string') {
          nicknameKeyToRelease = mData.groupNicknameKey.trim();
        }
      }
    } catch {
      // Best-effort lookup so removal proceeds smoothly
    }

    const batch = writeBatch(db);
    batch.delete(memberRef);
    batch.delete(indexRef);
    if (nicknameKeyToRelease) {
      batch.delete(doc(db, 'conversations', conversationId, 'nicknames', nicknameKeyToRelease));
    }
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, memberRef.path);
    }
  }
  invalidateCachedGroupMembers(conversationId);
}

/**
 * Sets or resets the current user's custom display name inside a specific group.
 * Enforces group-wide uniqueness both against active member names and via an atomic
 * Firestore transaction on `conversations/{cid}/nicknames/{nicknameKey}`, while
 * keeping `/users/{uid}` (the user's global profile) completely untouched.
 */
export async function updateGroupMemberNickname(
  conversationId: string,
  userId: string,
  nextNicknameRaw: string
): Promise<string | null> {
  if (!auth.currentUser || auth.currentUser.uid !== userId) {
    throw new Error('You can only change your own group name.');
  }

  const convRef = doc(db, 'conversations', conversationId);
  const convSnap = await getDoc(convRef);
  if (!convSnap.exists() || convSnap.data()?.type !== 'group') {
    throw new Error('Custom nicknames are only available inside group chats.');
  }

  const membersSnap = await getDocs(collection(db, 'conversations', conversationId, 'members'));
  const memberChecks: GroupNicknameMemberLike[] = await Promise.all(
    membersSnap.docs.map(async (d) => {
      const data = d.data() as Record<string, unknown>;
      const custom =
        typeof data.groupNickname === 'string' && data.groupNickname.trim()
          ? data.groupNickname.trim()
          : null;
      let profileName = String(data.displayName || 'User');
      if (d.id !== userId && !custom) {
        try {
          const uData = await getCachedUserProfileRaw(d.id);
          if (uData && typeof uData.displayName === 'string' && uData.displayName.trim()) {
            profileName = uData.displayName.trim();
          }
        } catch {
          // Fall back to member snapshot displayName
        }
      }
      return {
        userId: d.id,
        displayName: custom || profileName,
        profileDisplayName: profileName,
        groupNickname: custom,
      };
    })
  );

  const validation = validateGroupNickname(nextNicknameRaw, memberChecks, userId);
  if (!validation.valid) {
    throw new Error(validation.error);
  }

  const memberRef = doc(db, 'conversations', conversationId, 'members', userId);

  try {
    const result = await runTransaction(db, async (tx) => {
      const memberSnap = await tx.get(memberRef);
      if (!memberSnap.exists()) {
        throw new Error('You are no longer a member of this group.');
      }
      const memberData = memberSnap.data() as Record<string, unknown>;
      const oldKey =
        typeof memberData.groupNicknameKey === 'string' ? memberData.groupNicknameKey.trim() : '';

      const oldClaimRef = oldKey
        ? doc(db, 'conversations', conversationId, 'nicknames', oldKey)
        : null;
      const newKey = validation.isClear ? '' : validation.docId;
      const newClaimRef = newKey
        ? doc(db, 'conversations', conversationId, 'nicknames', newKey)
        : null;

      // Firestore transactions require all reads before any writes
      const oldClaimSnap = oldClaimRef ? await tx.get(oldClaimRef) : null;
      const newClaimSnap =
        newClaimRef && newKey !== oldKey
          ? await tx.get(newClaimRef)
          : newKey && newKey === oldKey
            ? oldClaimSnap
            : null;

      if (validation.isClear) {
        if (oldClaimRef && oldClaimSnap?.exists() && oldClaimSnap.data()?.userId === userId) {
          tx.delete(oldClaimRef);
        }
        tx.update(memberRef, {
          groupNickname: '',
          groupNicknameKey: '',
        });
        return null;
      }

      if (newClaimSnap?.exists() && newClaimSnap.data()?.userId !== userId) {
        throw new Error(
          'This name is already used by another member in this group. Choose a unique name.'
        );
      }

      if (
        oldClaimRef &&
        oldKey !== newKey &&
        oldClaimSnap?.exists() &&
        oldClaimSnap.data()?.userId === userId
      ) {
        tx.delete(oldClaimRef);
      }

      if (newClaimRef) {
        tx.set(newClaimRef, {
          conversationId,
          userId,
          nickname: validation.normalized,
          nicknameKey: newKey,
          updatedAt: serverTimestamp(),
        });
      }

      tx.update(memberRef, {
        groupNickname: validation.normalized,
        groupNicknameKey: newKey,
      });

      return validation.normalized;
    });
    invalidateCachedGroupMembers(conversationId);
    return result;
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message.includes('already used') ||
        error.message.includes('no longer a member') ||
        error.message.includes('unique name'))
    ) {
      throw error;
    }
    const errCode =
      error && typeof error === 'object' && 'code' in error
        ? String((error as { code?: string }).code)
        : '';
    if (errCode === 'permission-denied') {
      throw new Error(
        'This name is already reserved by another member in this group. Choose a unique name.'
      );
    }
    handleFirestoreError(error, OperationType.UPDATE, memberRef.path);
  }
}

export function subscribeTypingIndicators(
  conversationId: string,
  currentUid: string,
  onChange: (typingUserNames: string[]) => void
): Unsubscribe {
  const path = `conversations/${conversationId}/typing`;
  const typingQuery = query(
    collection(db, 'conversations', conversationId, 'typing'),
    limit(10)
  );
  return onSnapshot(
    typingQuery,
    (snap) => {
      const now = Date.now();
      const names: string[] = [];
      for (const d of snap.docs) {
        if (d.id === currentUid) continue;
        const data = d.data() as Record<string, unknown>;
        if (!data.isTyping) continue;
        const updatedMs = new Date(toIso(data.updatedAt)).getTime();
        if (now - updatedMs < 6500) {
          names.push(String(data.displayName || 'Someone'));
        }
      }
      onChange(names);
    },
    (error) => {
      if (!auth.currentUser || isPermissionDeniedError(error)) return;
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export async function setTypingIndicator(
  conversationId: string,
  user: UserProfile,
  isTyping: boolean,
  displayNameOverride?: string | null
): Promise<void> {
  if (!auth.currentUser || auth.currentUser.uid !== user.id) return;
  const ref = doc(db, 'conversations', conversationId, 'typing', user.id);
  try {
    await setDoc(ref, {
      userId: user.id,
      displayName:
        clampStr(displayNameOverride || user.displayName, BLUEPRINT_LIMITS.DISPLAY_NAME_MAX) ||
        'User',
      isTyping,
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Ephemeral typing updates fail softly if user left chat
  }
}

export async function sendCallSignal(
  conversationId: string,
  caller: UserProfile,
  targetUserId: string,
  signal: Record<string, unknown>
): Promise<void> {
  const signalId = crypto.randomUUID();
  const kind = String(signal.kind || 'hangup');
  const callKind = 'audio';
  const payload: Record<string, unknown> = {};
  if (signal.callId) payload.callId = String(signal.callId);
  if (typeof signal.reason === 'string' && signal.reason) {
    payload.reason = signal.reason.slice(0, 64);
  }
  if (signal.iceRestart === true) {
    payload.iceRestart = true;
  }
  if (signal.sdp && typeof signal.sdp === 'object') {
    const rawSdp = signal.sdp as { type?: unknown; sdp?: unknown };
    payload.sdp = {
      type: String(rawSdp.type || ''),
      sdp: String(rawSdp.sdp || ''),
    };
  }
  if (signal.candidate && typeof signal.candidate === 'object') {
    const clean = JSON.parse(JSON.stringify(signal.candidate)) as Record<string, unknown>;
    payload.candidate = clean;
  }
  if (Array.isArray(signal.candidates) && signal.candidates.length > 0) {
    payload.candidates = signal.candidates.map(
      (c) => JSON.parse(JSON.stringify(c)) as Record<string, unknown>
    );
  }

  const path = `users/${targetUserId}/incomingCalls/${signalId}`;
  try {
    await setDoc(doc(db, 'users', targetUserId, 'incomingCalls', signalId), {
      id: signalId,
      conversationId,
      fromUserId: caller.id,
      fromDisplayName: clampStr(caller.displayName, BLUEPRINT_LIMITS.DISPLAY_NAME_MAX) || 'Caller',
      fromAvatarUrl: compactAvatarUrlForMessage(caller.avatarUrl),
      targetUserId,
      kind,
      callKind,
      payload,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

const SIGNAL_SORT_PRIORITY: Record<string, number> = {
  offer: 0,
  answer: 1,
  'ice-candidate': 2,
  busy: 3,
  reject: 4,
  hangup: 5,
};

/**
 * Single per-user WebRTC call signaling inbox listener (`/users/{uid}/incomingCalls`).
 * Replaces up to 20 per-conversation `/calls` listeners with 1 zero-rule-read listener
 * while delivering instant calls across ALL direct conversations.
 */
export function subscribeIncomingCallSignals(
  currentUid: string,
  onSignal: (sig: {
    id: string;
    conversationId: string;
    fromUserId: string;
    fromDisplayName: string;
    fromAvatarUrl: string | null;
    signal: Record<string, unknown>;
  }) => void
): Unsubscribe {
  const seen = new Set<string>();
  let initialSnapshotHandled = false;
  const cleanupTimers: ReturnType<typeof setTimeout>[] = [];
  const path = `users/${currentUid}/incomingCalls`;
  const callsQuery = query(
    collection(db, 'users', currentUid, 'incomingCalls'),
    limit(25)
  );

  const unsub = onSnapshot(
    callsQuery,
    (snap) => {
      const isInitialSnapshot = !initialSnapshotHandled;
      initialSnapshotHandled = true;

      const addedDocs = snap
        .docChanges()
        .filter((change) => change.type === 'added')
        .map((change) => {
          const d = change.doc;
          const data = d.data({ serverTimestamps: 'estimate' }) as Record<string, unknown>;
          const kind = String(data.kind || '');
          const createdIso = toOptionalIso(data.createdAt);
          const createdAtMs = createdIso ? new Date(createdIso).getTime() : null;
          return { id: d.id, data, kind, createdAtMs };
        });

      addedDocs.sort((a, b) => {
        const pa = SIGNAL_SORT_PRIORITY[a.kind] ?? 10;
        const pb = SIGNAL_SORT_PRIORITY[b.kind] ?? 10;
        if (pa !== pb) return pa - pb;
        return (a.createdAtMs ?? 0) - (b.createdAtMs ?? 0);
      });

      for (const item of addedDocs) {
        if (seen.has(item.id)) continue;
        if (String(item.data.targetUserId || '') !== currentUid) continue;
        seen.add(item.id);

        if (
          item.kind === 'offer' &&
          !shouldAcceptIncomingCallOffer({
            isInitialSnapshot,
            createdAtMs: item.createdAtMs,
          })
        ) {
          void deleteDoc(doc(db, 'users', currentUid, 'incomingCalls', item.id)).catch(
            () => undefined
          );
          continue;
        }

        const deleteDelayMs = item.kind === 'offer' ? 6000 : 2500;
        const timer = setTimeout(() => {
          void deleteDoc(doc(db, 'users', currentUid, 'incomingCalls', item.id)).catch(
            () => undefined
          );
        }, deleteDelayMs);
        cleanupTimers.push(timer);

        const payload = (item.data.payload as Record<string, unknown>) || {};
        onSignal({
          id: item.id,
          conversationId: String(item.data.conversationId || ''),
          fromUserId: String(item.data.fromUserId || ''),
          fromDisplayName: String(item.data.fromDisplayName || 'Caller'),
          fromAvatarUrl: item.data.fromAvatarUrl ? String(item.data.fromAvatarUrl) : null,
          signal: {
            kind: item.kind,
            callKind: String(item.data.callKind || 'audio'),
            ...payload,
          },
        });
      }
    },
    (error) => {
      if (!auth.currentUser) return;
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );

  return () => {
    for (const t of cleanupTimers) clearTimeout(t);
    cleanupTimers.length = 0;
    unsub();
  };
}

export function subscribeCallSignals(
  conversationId: string,
  currentUid: string,
  onSignal: (sig: {
    id: string;
    conversationId: string;
    fromUserId: string;
    fromDisplayName: string;
    fromAvatarUrl: string | null;
    signal: Record<string, unknown>;
  }) => void
): Unsubscribe {
  const seen = new Set<string>();
  let initialSnapshotHandled = false;
  const cleanupTimers: ReturnType<typeof setTimeout>[] = [];
  const path = `conversations/${conversationId}/calls`;
  const callsQuery = query(
    collection(db, 'conversations', conversationId, 'calls'),
    where('targetUserId', '==', currentUid),
    limit(25)
  );

  const unsub = onSnapshot(
    callsQuery,
    (snap) => {
      const isInitialSnapshot = !initialSnapshotHandled;
      initialSnapshotHandled = true;

      const addedDocs = snap
        .docChanges()
        .filter((change) => change.type === 'added')
        .map((change) => {
          const d = change.doc;
          const data = d.data({ serverTimestamps: 'estimate' }) as Record<string, unknown>;
          const kind = String(data.kind || '');
          const createdIso = toOptionalIso(data.createdAt);
          const createdAtMs = createdIso ? new Date(createdIso).getTime() : null;
          return { id: d.id, data, kind, createdAtMs };
        });

      addedDocs.sort((a, b) => {
        const pa = SIGNAL_SORT_PRIORITY[a.kind] ?? 10;
        const pb = SIGNAL_SORT_PRIORITY[b.kind] ?? 10;
        if (pa !== pb) return pa - pb;
        return (a.createdAtMs ?? 0) - (b.createdAtMs ?? 0);
      });

      for (const item of addedDocs) {
        if (seen.has(item.id)) continue;
        if (String(item.data.targetUserId || '') !== currentUid) continue;
        seen.add(item.id);

        if (
          item.kind === 'offer' &&
          !shouldAcceptIncomingCallOffer({
            isInitialSnapshot,
            createdAtMs: item.createdAtMs,
          })
        ) {
          void deleteDoc(doc(db, 'conversations', conversationId, 'calls', item.id)).catch(
            () => undefined
          );
          continue;
        }

        const deleteDelayMs = item.kind === 'offer' ? 6000 : 2500;
        const timer = setTimeout(() => {
          void deleteDoc(doc(db, 'conversations', conversationId, 'calls', item.id)).catch(
            () => undefined
          );
        }, deleteDelayMs);
        cleanupTimers.push(timer);

        const payload = (item.data.payload as Record<string, unknown>) || {};
        onSignal({
          id: item.id,
          conversationId,
          fromUserId: String(item.data.fromUserId || ''),
          fromDisplayName: String(item.data.fromDisplayName || 'Caller'),
          fromAvatarUrl: item.data.fromAvatarUrl ? String(item.data.fromAvatarUrl) : null,
          signal: {
            kind: item.kind,
            callKind: String(item.data.callKind || 'audio'),
            ...payload,
          },
        });
      }
    },
    (error) => {
      if (!auth.currentUser) return;
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );

  return () => {
    for (const t of cleanupTimers) clearTimeout(t);
    cleanupTimers.length = 0;
    unsub();
  };
}
