import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  type Unsubscribe,
} from 'firebase/firestore';
import { auth, db } from './client';
import { handleFirestoreError, OperationType } from './errors';
import type {
  AdminConversationRecord,
  AdminEntryRecord,
  AdminPlatformConfig,
  AdminReportRecord,
  AdminReportStatus,
  AdminUserRecord,
} from '@/lib/admin/analytics';
import type { MessageType } from '@/types/messaging';

function toIso(ts: unknown): string {
  if (ts instanceof Timestamp) {
    return ts.toDate().toISOString();
  }
  if (
    ts &&
    typeof ts === 'object' &&
    'toDate' in ts &&
    typeof (ts as { toDate: () => Date }).toDate === 'function'
  ) {
    return (ts as { toDate: () => Date }).toDate().toISOString();
  }
  if (typeof ts === 'string' && ts) return ts;
  return new Date().toISOString();
}

function toOptionalIso(ts: unknown): string | null {
  if (!ts) return null;
  return toIso(ts);
}

function clampStr(val: string | null | undefined, max: number): string {
  return (val ?? '').trim().slice(0, max);
}

export const DEFAULT_PLATFORM_CONFIG: AdminPlatformConfig = {
  announcementBanner: '',
  announcementTone: 'info',
  allowNewRegistrations: true,
  allowGroupCreation: true,
  updatedBy: '',
  updatedAt: null,
};

export async function checkIsExplicitAdminDoc(uid: string): Promise<boolean> {
  if (!auth.currentUser || auth.currentUser.uid !== uid) return false;
  try {
    const snap = await getDoc(doc(db, 'admins', uid));
    return snap.exists();
  } catch {
    return false;
  }
}

export function subscribePlatformConfig(
  onChange: (config: AdminPlatformConfig) => void
): Unsubscribe {
  return onSnapshot(
    doc(db, 'adminConfig', 'platform'),
    (snap) => {
      if (!snap.exists()) {
        onChange(DEFAULT_PLATFORM_CONFIG);
        return;
      }
      const d = snap.data() as Record<string, unknown>;
      onChange({
        announcementBanner: String(d.announcementBanner || ''),
        announcementTone: d.announcementTone === 'warning' ? 'warning' : 'info',
        allowNewRegistrations: d.allowNewRegistrations !== false,
        allowGroupCreation: d.allowGroupCreation !== false,
        updatedBy: String(d.updatedBy || ''),
        updatedAt: toOptionalIso(d.updatedAt),
      });
    },
    () => {
      // Soft fallback if not yet created or user signed out
      onChange(DEFAULT_PLATFORM_CONFIG);
    }
  );
}

export function subscribeAdminUsers(
  onChange: (users: AdminUserRecord[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const path = 'users';
  return onSnapshot(
    collection(db, 'users'),
    (snap) => {
      const items: AdminUserRecord[] = snap.docs.map((d) => {
        const data = d.data() as Record<string, unknown>;
        return {
          uid: d.id,
          username: String(data.username || 'user'),
          displayName: String(data.displayName || 'Kestrel User'),
          avatarUrl: data.avatarUrl ? String(data.avatarUrl) : null,
          bio: String(data.bio || ''),
          onboardingCompleted: Boolean(data.onboardingCompleted),
          discoverableByUsername: data.discoverableByUsername !== false,
          showOnline: data.showOnline !== false,
          showLastSeen: data.showLastSeen !== false,
          isOnline: Boolean(data.isOnline),
          isSuspended: Boolean(data.isSuspended),
          lastSeenAt: toOptionalIso(data.lastSeenAt),
          createdAt: toIso(data.createdAt),
          updatedAt: toIso(data.updatedAt),
        };
      });
      onChange(items);
    },
    (error) => {
      if (!auth.currentUser) return;
      if (onError) {
        onError(error);
        return;
      }
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export function subscribeAdminConversations(
  onChange: (conversations: AdminConversationRecord[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const path = 'conversations';
  return onSnapshot(
    collection(db, 'conversations'),
    (snap) => {
      const items: AdminConversationRecord[] = snap.docs.map((d) => {
        const data = d.data() as Record<string, unknown>;
        return {
          id: d.id,
          type: data.type === 'group' ? 'group' : 'direct',
          title: String(data.title || ''),
          description: String(data.description || ''),
          createdBy: String(data.createdBy || ''),
          lastMessageId: String(data.lastMessageId || ''),
          lastMessagePreview: String(data.lastMessagePreview || ''),
          lastMessageSenderId: String(data.lastMessageSenderId || ''),
          lastMessageSenderName: String(data.lastMessageSenderName || ''),
          lastMessageType: (data.lastMessageType as MessageType) || 'text',
          lastMessageAt: toOptionalIso(data.lastMessageAt),
          createdAt: toIso(data.createdAt),
          updatedAt: toIso(data.updatedAt),
        };
      });
      onChange(items);
    },
    (error) => {
      if (!auth.currentUser) return;
      if (onError) {
        onError(error);
        return;
      }
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export function subscribeAdminReports(
  onChange: (reports: AdminReportRecord[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const path = 'reports';
  return onSnapshot(
    query(collection(db, 'reports'), orderBy('createdAt', 'desc')),
    (snap) => {
      const items: AdminReportRecord[] = snap.docs.map((d) => {
        const data = d.data() as Record<string, unknown>;
        const rawStatus = String(data.status || 'open');
        const status: AdminReportStatus =
          rawStatus === 'reviewing' || rawStatus === 'resolved' || rawStatus === 'dismissed'
            ? rawStatus
            : 'open';
        const rawReason = String(data.reason || 'other');
        const reason: AdminReportRecord['reason'] =
          rawReason === 'spam' ||
          rawReason === 'harassment' ||
          rawReason === 'impersonation' ||
          rawReason === 'inappropriate_content'
            ? rawReason
            : 'other';

        return {
          id: d.id,
          reporterId: String(data.reporterId || ''),
          reportedUserId: String(data.reportedUserId || ''),
          messageId: String(data.messageId || ''),
          reason,
          details: String(data.details || ''),
          status,
          reviewedBy: data.reviewedBy ? String(data.reviewedBy) : null,
          resolutionNote: String(data.resolutionNote || ''),
          createdAt: toIso(data.createdAt),
          updatedAt: toOptionalIso(data.updatedAt),
        };
      });
      onChange(items);
    },
    (error) => {
      if (!auth.currentUser) return;
      if (onError) {
        onError(error);
        return;
      }
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export function subscribeAdminEntries(
  onChange: (entries: AdminEntryRecord[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const path = 'admins';
  return onSnapshot(
    collection(db, 'admins'),
    (snap) => {
      const items: AdminEntryRecord[] = snap.docs.map((d) => {
        const data = d.data() as Record<string, unknown>;
        return {
          uid: d.id,
          email: String(data.email || ''),
          grantedBy: String(data.grantedBy || ''),
          createdAt: toIso(data.createdAt),
        };
      });
      onChange(items);
    },
    (error) => {
      if (!auth.currentUser) return;
      if (onError) {
        onError(error);
        return;
      }
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export async function adminUpdateUserModeration(
  targetUid: string,
  patch: { isSuspended?: boolean; discoverableByUsername?: boolean }
): Promise<void> {
  const payload: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };
  if (typeof patch.isSuspended === 'boolean') {
    payload.isSuspended = patch.isSuspended;
  }
  if (typeof patch.discoverableByUsername === 'boolean') {
    payload.discoverableByUsername = patch.discoverableByUsername;
  }
  const path = `users/${targetUid}`;
  try {
    await updateDoc(doc(db, 'users', targetUid), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function adminUpdateReportStatus(
  reportId: string,
  adminUid: string,
  status: AdminReportStatus,
  resolutionNote = ''
): Promise<void> {
  const path = `reports/${reportId}`;
  try {
    await updateDoc(doc(db, 'reports', reportId), {
      status,
      reviewedBy: clampStr(adminUid, 128),
      resolutionNote: clampStr(resolutionNote, 300),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function adminDeleteReport(reportId: string): Promise<void> {
  const path = `reports/${reportId}`;
  try {
    await deleteDoc(doc(db, 'reports', reportId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function adminSavePlatformConfig(
  adminUid: string,
  config: Omit<AdminPlatformConfig, 'updatedBy' | 'updatedAt'>
): Promise<void> {
  const path = 'adminConfig/platform';
  try {
    await setDoc(doc(db, 'adminConfig', 'platform'), {
      announcementBanner: clampStr(config.announcementBanner, 240),
      announcementTone: config.announcementTone === 'warning' ? 'warning' : 'info',
      allowNewRegistrations: Boolean(config.allowNewRegistrations),
      allowGroupCreation: Boolean(config.allowGroupCreation),
      updatedBy: clampStr(adminUid, 128),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function adminGrantAccess(
  targetUid: string,
  targetEmail: string,
  grantedByUid: string
): Promise<void> {
  const cleanUid = clampStr(targetUid, 128);
  const cleanEmail = clampStr(targetEmail, 160).toLowerCase();
  if (!cleanUid || !/^[a-zA-Z0-9_-]+$/.test(cleanUid)) {
    throw new Error('Provide a valid user UID.');
  }
  if (!cleanEmail || !cleanEmail.includes('@')) {
    throw new Error('Provide a valid email address.');
  }
  const path = `admins/${cleanUid}`;
  try {
    await setDoc(doc(db, 'admins', cleanUid), {
      uid: cleanUid,
      email: cleanEmail,
      grantedBy: clampStr(grantedByUid, 128),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function adminRevokeAccess(targetUid: string): Promise<void> {
  const path = `admins/${targetUid}`;
  try {
    await deleteDoc(doc(db, 'admins', targetUid));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
