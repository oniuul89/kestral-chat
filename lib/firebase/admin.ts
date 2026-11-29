import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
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
import {
  estimateUtf8Bytes,
  toUtcDayKey,
  type AdminConversationRecord,
  type AdminConversationTelemetry,
  type AdminGroupMemberRecord,
  type AdminPlatformConfig,
  type AdminReportRecord,
  type AdminReportStatus,
  type AdminUserRecord,
} from '@/lib/admin/analytics';
import {
  DAY_MS,
  DEFAULT_RETENTION_KEEP_DAYS,
  DEFAULT_RETENTION_POLICY,
  isTimestampOlderThanCutoff,
  sanitizeRetentionPolicyInput,
  type AdminRetentionPolicy,
  type RetentionCleanupResult,
} from '@/lib/admin/retention';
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
      onChange(DEFAULT_PLATFORM_CONFIG);
    }
  );
}

export function subscribeRetentionPolicy(
  onChange: (policy: AdminRetentionPolicy, exists: boolean) => void
): Unsubscribe {
  return onSnapshot(
    doc(db, 'adminConfig', 'retention'),
    (snap) => {
      if (!snap.exists()) {
        onChange(DEFAULT_RETENTION_POLICY, false);
        return;
      }
      const d = snap.data() as Record<string, unknown>;
      const sanitized = sanitizeRetentionPolicyInput({
        enabled: d.enabled !== false,
        cycleDays: typeof d.cycleDays === 'number' ? d.cycleDays : undefined,
        keepRecentDays: typeof d.keepRecentDays === 'number' ? d.keepRecentDays : undefined,
        quotaBytes: typeof d.quotaBytes === 'number' ? d.quotaBytes : undefined,
      });
      onChange(
        {
          ...sanitized,
          lastRunAt: toOptionalIso(d.lastRunAt),
          nextRunAt: toOptionalIso(d.nextRunAt),
          lastDeletedMessages:
            typeof d.lastDeletedMessages === 'number' && Number.isFinite(d.lastDeletedMessages)
              ? Math.max(0, Math.round(d.lastDeletedMessages))
              : 0,
          lastDeletedAttachments:
            typeof d.lastDeletedAttachments === 'number' &&
            Number.isFinite(d.lastDeletedAttachments)
              ? Math.max(0, Math.round(d.lastDeletedAttachments))
              : 0,
          lastFreedBytes:
            typeof d.lastFreedBytes === 'number' && Number.isFinite(d.lastFreedBytes)
              ? Math.max(0, Math.round(d.lastFreedBytes))
              : 0,
          totalRuns:
            typeof d.totalRuns === 'number' && Number.isFinite(d.totalRuns)
              ? Math.max(0, Math.round(d.totalRuns))
              : 0,
          totalFreedBytes:
            typeof d.totalFreedBytes === 'number' && Number.isFinite(d.totalFreedBytes)
              ? Math.max(0, Math.round(d.totalFreedBytes))
              : 0,
          updatedBy: String(d.updatedBy || ''),
          updatedAt: toOptionalIso(d.updatedAt),
        },
        true
      );
    },
    () => {
      onChange(DEFAULT_RETENTION_POLICY, false);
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
          avatarUrl: data.avatarUrl ? String(data.avatarUrl) : null,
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

async function runInBatches<T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T) => Promise<R>
): Promise<R[]> {
  const results: R[] = [];
  for (let i = 0; i < items.length; i += concurrency) {
    const slice = items.slice(i, i + concurrency);
    const batch = await Promise.all(slice.map(worker));
    results.push(...batch);
  }
  return results;
}

export async function fetchAdminUserEmails(
  userIds: string[]
): Promise<Record<string, string>> {
  const emailMap: Record<string, string> = {};
  await runInBatches(userIds, 8, async (uid) => {
    try {
      const snap = await getDoc(doc(db, 'users', uid, 'private', 'settings'));
      if (snap.exists()) {
        const data = snap.data() as Record<string, unknown>;
        if (typeof data.email === 'string' && data.email) {
          emailMap[uid] = data.email;
        }
      }
    } catch {
      // Ignore missing or unreadable private doc
    }
  });
  return emailMap;
}

export async function fetchAdminConversationTelemetry(
  conversationIds: string[],
  nowMs: number = Date.now(),
  keepRecentDays: number = DEFAULT_RETENTION_KEEP_DAYS
): Promise<Record<string, AdminConversationTelemetry>> {
  const cutoff24h = nowMs - DAY_MS;
  const cutoff7d = nowMs - 7 * DAY_MS;
  const retentionCutoffMs = nowMs - Math.max(1, Math.round(keepRecentDays)) * DAY_MS;

  const entries = await runInBatches(conversationIds, 6, async (conversationId) => {
    const messageTypeCounts: Record<MessageType, number> = {
      text: 0,
      image: 0,
      audio: 0,
      file: 0,
      system: 0,
    };
    const dailyMessageCounts: Record<string, number> = {};

    let memberCount = 0;
    let messageCount = 0;
    let messagesLast24h = 0;
    let messagesLast7d = 0;
    let messageBytes = 0;
    let attachmentCount = 0;
    let attachmentBytes = 0;
    let prunableMessageCount = 0;
    let prunableAttachmentCount = 0;
    let prunableBytes = 0;
    let preservedMessageCount = 0;
    let preservedAttachmentCount = 0;
    let preservedBytes = 0;

    try {
      const [membersSnap, messagesSnap, attachmentsSnap] = await Promise.all([
        getDocs(collection(db, 'conversations', conversationId, 'members')),
        getDocs(collection(db, 'conversations', conversationId, 'messages')),
        getDocs(collection(db, 'conversations', conversationId, 'attachments')),
      ]);

      memberCount = membersSnap.size;
      messageCount = messagesSnap.size;

      for (const msgDoc of messagesSnap.docs) {
        const d = msgDoc.data() as Record<string, unknown>;
        const rawType = String(d.messageType || 'text') as MessageType;
        const mType: MessageType = rawType in messageTypeCounts ? rawType : 'text';
        messageTypeCounts[mType] += 1;

        const iso = toIso(d.createdAt);
        const ms = Date.parse(iso);
        if (Number.isFinite(ms)) {
          if (ms >= cutoff24h) messagesLast24h += 1;
          if (ms >= cutoff7d) messagesLast7d += 1;
          const dayKey = toUtcDayKey(new Date(ms));
          dailyMessageCounts[dayKey] = (dailyMessageCounts[dayKey] ?? 0) + 1;
        }

        const msgBytes = estimateUtf8Bytes({
          id: msgDoc.id,
          senderId: d.senderId,
          senderName: d.senderName,
          body: d.body,
          messageType: mType,
          attachments: d.attachments,
        });
        messageBytes += msgBytes;

        if (isTimestampOlderThanCutoff(ms, retentionCutoffMs)) {
          prunableMessageCount += 1;
          prunableBytes += msgBytes;
        } else {
          preservedMessageCount += 1;
          preservedBytes += msgBytes;
        }
      }

      attachmentCount = attachmentsSnap.size;
      for (const attDoc of attachmentsSnap.docs) {
        const d = attDoc.data() as Record<string, unknown>;
        const fileSize =
          typeof d.fileSize === 'number' && Number.isFinite(d.fileSize) ? d.fileSize : 0;
        const inlineSize = typeof d.inlineData === 'string' ? estimateUtf8Bytes(d.inlineData) : 0;
        const attBytes = Math.max(fileSize, inlineSize);
        attachmentBytes += attBytes;

        const attMs = Date.parse(toIso(d.createdAt));
        if (isTimestampOlderThanCutoff(attMs, retentionCutoffMs)) {
          prunableAttachmentCount += 1;
          prunableBytes += attBytes;
        } else {
          preservedAttachmentCount += 1;
          preservedBytes += attBytes;
        }
      }
    } catch {
      // Soft fallback per conversation so one inaccessible thread never breaks the dashboard
    }

    const record: AdminConversationTelemetry = {
      conversationId,
      memberCount,
      messageCount,
      messagesLast24h,
      messagesLast7d,
      messageBytes,
      attachmentCount,
      attachmentBytes,
      prunableMessageCount,
      prunableAttachmentCount,
      prunableBytes,
      preservedMessageCount,
      preservedAttachmentCount,
      preservedBytes,
      messageTypeCounts,
      dailyMessageCounts,
    };

    return [conversationId, record] as const;
  });

  return Object.fromEntries(entries);
}

export async function fetchAdminGroupMembers(
  conversationId: string
): Promise<AdminGroupMemberRecord[]> {
  const path = `conversations/${conversationId}/members`;
  try {
    const snap = await getDocs(collection(db, 'conversations', conversationId, 'members'));
    return snap.docs.map((d) => {
      const data = d.data() as Record<string, unknown>;
      const rawRole = String(data.role || 'member');
      const role: 'owner' | 'admin' | 'member' =
        rawRole === 'owner' || rawRole === 'admin' ? rawRole : 'member';
      return {
        userId: d.id,
        conversationId,
        displayName: String(data.displayName || 'Member'),
        username: String(data.username || 'user'),
        avatarUrl: data.avatarUrl ? String(data.avatarUrl) : null,
        role,
        joinedAt: toIso(data.joinedAt),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
    return [];
  }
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

export async function adminRemoveUser(
  targetUid: string,
  actingAdminUid: string
): Promise<void> {
  if (!targetUid || targetUid === actingAdminUid) {
    throw new Error('Cannot remove the active administrator account.');
  }

  const path = `users/${targetUid}`;
  try {
    // 1. Clean up per-user conversation index & remove them from each conversation's members list
    const userConvsSnap = await getDocs(collection(db, 'users', targetUid, 'conversations'));
    await runInBatches(userConvsSnap.docs, 6, async (convIndexDoc) => {
      const cid = convIndexDoc.id;
      try {
        await deleteDoc(doc(db, 'conversations', cid, 'members', targetUid));
      } catch {
        // Member record might already be gone
      }
      await deleteDoc(convIndexDoc.ref);
    });

    // 2. Delete private settings, contacts, and blocks subcollections
    const subcollections = ['private', 'contacts', 'blocks'] as const;
    for (const sub of subcollections) {
      const subSnap = await getDocs(collection(db, 'users', targetUid, sub));
      await runInBatches(subSnap.docs, 8, async (d) => {
        await deleteDoc(d.ref);
      });
    }

    // 3. Delete any legacy /admins entry for this UID
    try {
      await deleteDoc(doc(db, 'admins', targetUid));
    } catch {
      // Ignore if none exists
    }

    // 4. Delete the public user profile document
    await deleteDoc(doc(db, 'users', targetUid));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function adminDeleteGroup(conversationId: string): Promise<void> {
  const path = `conversations/${conversationId}`;
  try {
    // 1. Remove each member's conversation index entry and member document
    const membersSnap = await getDocs(collection(db, 'conversations', conversationId, 'members'));
    await runInBatches(membersSnap.docs, 6, async (memberDoc) => {
      const uid = memberDoc.id;
      try {
        await deleteDoc(doc(db, 'users', uid, 'conversations', conversationId));
      } catch {
        // Ignore if index doc is already missing
      }
      await deleteDoc(memberDoc.ref);
    });

    // 2. Delete attachments and their binary chunks
    const attachmentsSnap = await getDocs(
      collection(db, 'conversations', conversationId, 'attachments')
    );
    await runInBatches(attachmentsSnap.docs, 4, async (attDoc) => {
      const chunksSnap = await getDocs(
        collection(db, 'conversations', conversationId, 'attachments', attDoc.id, 'chunks')
      );
      await runInBatches(chunksSnap.docs, 8, async (chunkDoc) => {
        await deleteDoc(chunkDoc.ref);
      });
      await deleteDoc(attDoc.ref);
    });

    // 3. Delete messages, reactions, typing indicators, and call signals
    const subcollections = ['messages', 'reactions', 'typing', 'calls'] as const;
    for (const sub of subcollections) {
      const snap = await getDocs(collection(db, 'conversations', conversationId, sub));
      await runInBatches(snap.docs, 10, async (d) => {
        await deleteDoc(d.ref);
      });
    }

    // 4. Delete the conversation document itself
    await deleteDoc(doc(db, 'conversations', conversationId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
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

export async function adminSaveRetentionPolicy(
  adminUid: string,
  patch: {
    enabled?: boolean;
    cycleDays?: number;
    keepRecentDays?: number;
    quotaBytes?: number;
  },
  existing: AdminRetentionPolicy = DEFAULT_RETENTION_POLICY
): Promise<void> {
  const sanitized = sanitizeRetentionPolicyInput({
    enabled: patch.enabled ?? existing.enabled,
    cycleDays: patch.cycleDays ?? existing.cycleDays,
    keepRecentDays: patch.keepRecentDays ?? existing.keepRecentDays,
    quotaBytes: patch.quotaBytes ?? existing.quotaBytes,
  });

  const nowMs = Date.now();
  const parsedLast = existing.lastRunAt ? Date.parse(existing.lastRunAt) : Number.NaN;
  const parsedNext = existing.nextRunAt ? Date.parse(existing.nextRunAt) : Number.NaN;
  const cycleChanged = sanitized.cycleDays !== existing.cycleDays;

  let nextRunMs: number;
  if (!cycleChanged && Number.isFinite(parsedNext) && parsedNext > 0) {
    nextRunMs = parsedNext;
  } else if (Number.isFinite(parsedLast) && parsedLast > 0) {
    nextRunMs = parsedLast + sanitized.cycleDays * DAY_MS;
  } else {
    nextRunMs = nowMs + sanitized.cycleDays * DAY_MS;
  }

  const path = 'adminConfig/retention';
  try {
    await setDoc(doc(db, 'adminConfig', 'retention'), {
      enabled: sanitized.enabled,
      cycleDays: sanitized.cycleDays,
      keepRecentDays: sanitized.keepRecentDays,
      quotaBytes: sanitized.quotaBytes,
      lastRunAt:
        Number.isFinite(parsedLast) && parsedLast > 0 ? Timestamp.fromMillis(parsedLast) : null,
      nextRunAt: Timestamp.fromMillis(nextRunMs),
      lastDeletedMessages: Math.max(0, Math.round(existing.lastDeletedMessages || 0)),
      lastDeletedAttachments: Math.max(0, Math.round(existing.lastDeletedAttachments || 0)),
      lastFreedBytes: Math.max(0, Math.round(existing.lastFreedBytes || 0)),
      totalRuns: Math.max(0, Math.round(existing.totalRuns || 0)),
      totalFreedBytes: Math.max(0, Math.round(existing.totalFreedBytes || 0)),
      updatedBy: clampStr(adminUid, 128),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function runAdminRetentionCleanup(params: {
  adminUid: string;
  conversationIds: string[];
  policy: AdminRetentionPolicy;
  nowMs?: number;
}): Promise<RetentionCleanupResult> {
  const { adminUid, conversationIds, policy } = params;
  const nowMs = params.nowMs ?? Date.now();
  const sanitized = sanitizeRetentionPolicyInput({
    enabled: policy.enabled,
    cycleDays: policy.cycleDays,
    keepRecentDays: policy.keepRecentDays,
    quotaBytes: policy.quotaBytes,
  });

  const cutoffMs = nowMs - sanitized.keepRecentDays * DAY_MS;

  let deletedMessages = 0;
  let deletedAttachments = 0;
  let deletedChunks = 0;
  let deletedReactions = 0;
  let deletedCallSignals = 0;
  let freedBytes = 0;
  let preservedMessages = 0;
  let preservedAttachments = 0;

  await runInBatches(conversationIds, 4, async (conversationId) => {
    // 1. Prune messages strictly older than cutoffMs (keep recent keepRecentDays untouched)
    try {
      const messagesSnap = await getDocs(
        collection(db, 'conversations', conversationId, 'messages')
      );
      const expiredMessages: typeof messagesSnap.docs = [];
      for (const msgDoc of messagesSnap.docs) {
        const d = msgDoc.data() as Record<string, unknown>;
        const ms = Date.parse(toIso(d.createdAt));
        if (isTimestampOlderThanCutoff(ms, cutoffMs)) {
          expiredMessages.push(msgDoc);
          freedBytes += estimateUtf8Bytes({
            id: msgDoc.id,
            senderId: d.senderId,
            senderName: d.senderName,
            body: d.body,
            messageType: d.messageType,
            attachments: d.attachments,
          });
        } else {
          preservedMessages += 1;
        }
      }
      await runInBatches(expiredMessages, 10, async (msgDoc) => {
        await deleteDoc(msgDoc.ref);
        deletedMessages += 1;
      });
    } catch {
      // Continue remaining conversations safely
    }

    // 2. Prune shared media/file/audio attachments & their binary chunks strictly older than cutoffMs
    try {
      const attachmentsSnap = await getDocs(
        collection(db, 'conversations', conversationId, 'attachments')
      );
      const expiredAttachments: typeof attachmentsSnap.docs = [];
      for (const attDoc of attachmentsSnap.docs) {
        const d = attDoc.data() as Record<string, unknown>;
        const ms = Date.parse(toIso(d.createdAt));
        if (isTimestampOlderThanCutoff(ms, cutoffMs)) {
          expiredAttachments.push(attDoc);
          const fileSize =
            typeof d.fileSize === 'number' && Number.isFinite(d.fileSize) ? d.fileSize : 0;
          const inlineSize =
            typeof d.inlineData === 'string' ? estimateUtf8Bytes(d.inlineData) : 0;
          freedBytes += Math.max(fileSize, inlineSize);
        } else {
          preservedAttachments += 1;
        }
      }
      await runInBatches(expiredAttachments, 4, async (attDoc) => {
        const chunksSnap = await getDocs(
          collection(db, 'conversations', conversationId, 'attachments', attDoc.id, 'chunks')
        );
        await runInBatches(chunksSnap.docs, 8, async (chunkDoc) => {
          await deleteDoc(chunkDoc.ref);
          deletedChunks += 1;
        });
        await deleteDoc(attDoc.ref);
        deletedAttachments += 1;
      });
    } catch {
      // Continue safely
    }

    // 3. Prune expired message reactions strictly older than cutoffMs
    try {
      const reactionsSnap = await getDocs(
        collection(db, 'conversations', conversationId, 'reactions')
      );
      const expiredReactions = reactionsSnap.docs.filter((docSnap) => {
        const d = docSnap.data() as Record<string, unknown>;
        return isTimestampOlderThanCutoff(Date.parse(toIso(d.createdAt)), cutoffMs);
      });
      await runInBatches(expiredReactions, 10, async (docSnap) => {
        freedBytes += estimateUtf8Bytes(docSnap.data());
        await deleteDoc(docSnap.ref);
        deletedReactions += 1;
      });
    } catch {
      // Continue safely
    }

    // 4. Prune stale call signaling records strictly older than cutoffMs
    try {
      const callsSnap = await getDocs(collection(db, 'conversations', conversationId, 'calls'));
      const expiredCalls = callsSnap.docs.filter((docSnap) => {
        const d = docSnap.data() as Record<string, unknown>;
        return isTimestampOlderThanCutoff(Date.parse(toIso(d.createdAt)), cutoffMs);
      });
      await runInBatches(expiredCalls, 10, async (docSnap) => {
        freedBytes += estimateUtf8Bytes(docSnap.data());
        await deleteDoc(docSnap.ref);
        deletedCallSignals += 1;
      });
    } catch {
      // Continue safely
    }
  });

  const roundedFreed = Math.max(0, Math.round(freedBytes));
  const nextRunMs = nowMs + sanitized.cycleDays * DAY_MS;

  const path = 'adminConfig/retention';
  try {
    await setDoc(doc(db, 'adminConfig', 'retention'), {
      enabled: sanitized.enabled,
      cycleDays: sanitized.cycleDays,
      keepRecentDays: sanitized.keepRecentDays,
      quotaBytes: sanitized.quotaBytes,
      lastRunAt: Timestamp.fromMillis(nowMs),
      nextRunAt: Timestamp.fromMillis(nextRunMs),
      lastDeletedMessages: deletedMessages,
      lastDeletedAttachments: deletedAttachments,
      lastFreedBytes: roundedFreed,
      totalRuns: Math.max(0, Math.round((policy.totalRuns || 0) + 1)),
      totalFreedBytes: Math.max(0, Math.round((policy.totalFreedBytes || 0) + roundedFreed)),
      updatedBy: clampStr(adminUid, 128),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }

  return {
    deletedMessages,
    deletedAttachments,
    deletedChunks,
    deletedReactions,
    deletedCallSignals,
    freedBytes: roundedFreed,
    preservedMessages,
    preservedAttachments,
    ranAtIso: new Date(nowMs).toISOString(),
    nextRunAtIso: new Date(nextRunMs).toISOString(),
  };
}
