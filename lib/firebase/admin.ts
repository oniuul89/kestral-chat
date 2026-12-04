import {
  collection,
  deleteDoc,
  deleteField,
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
import { buildDeletedUserRecordPayload } from './account-deletion';
import { clearReadOptimizationCaches } from './messaging';
import {
  doesDirectConversationInvolveUser,
  extractDirectParticipantUids,
  isDirectConversationOrphaned,
  selectNextGroupLastMessage,
  type OrphanPurgeSummary,
  type RemainingGroupMessageSummary,
} from '@/lib/admin/user-purge';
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

async function deleteAttachmentWithChunks(
  conversationId: string,
  attachmentId: string
): Promise<void> {
  try {
    const chunksSnap = await getDocs(
      collection(db, 'conversations', conversationId, 'attachments', attachmentId, 'chunks')
    );
    await runInBatches(chunksSnap.docs, 8, async (chunkDoc) => {
      await deleteDoc(chunkDoc.ref);
    });
  } catch {
    // Ignore missing chunks
  }
  await deleteDoc(doc(db, 'conversations', conversationId, 'attachments', attachmentId));
}

async function purgeEntireConversation(
  conversationId: string,
  extraParticipantUids: string[] = []
): Promise<{ deletedMessages: number; deletedAttachments: number }> {
  let deletedMessages = 0;
  let deletedAttachments = 0;

  const participantUids = new Set<string>(extraParticipantUids.filter(Boolean));

  // 1. Remove each member document and collect all participant UIDs
  try {
    const membersSnap = await getDocs(collection(db, 'conversations', conversationId, 'members'));
    await runInBatches(membersSnap.docs, 6, async (memberDoc) => {
      participantUids.add(memberDoc.id);
      await deleteDoc(memberDoc.ref);
    });
  } catch {
    // Continue safely
  }

  // 2. Remove every participant's sidebar conversation index entry
  await runInBatches(Array.from(participantUids), 6, async (uid) => {
    try {
      await deleteDoc(doc(db, 'users', uid, 'conversations', conversationId));
    } catch {
      // Index doc may already be absent
    }
  });

  // 3. Delete attachments and their binary chunks
  try {
    const attachmentsSnap = await getDocs(
      collection(db, 'conversations', conversationId, 'attachments')
    );
    await runInBatches(attachmentsSnap.docs, 4, async (attDoc) => {
      await deleteAttachmentWithChunks(conversationId, attDoc.id);
      deletedAttachments += 1;
    });
  } catch {
    // Continue safely
  }

  // 4. Delete messages, reactions, typing indicators, nicknames, and call signals
  const subcollections = ['messages', 'reactions', 'typing', 'nicknames', 'calls'] as const;
  for (const sub of subcollections) {
    try {
      const snap = await getDocs(collection(db, 'conversations', conversationId, sub));
      await runInBatches(snap.docs, 10, async (d) => {
        await deleteDoc(d.ref);
        if (sub === 'messages') deletedMessages += 1;
      });
    } catch {
      // Continue safely
    }
  }

  // 5. Delete the conversation document itself
  await deleteDoc(doc(db, 'conversations', conversationId));

  return { deletedMessages, deletedAttachments };
}

async function purgeUserTracesFromGroupConversation(params: {
  conversationId: string;
  convData: Record<string, unknown>;
  shouldDeleteUid: (uid: string) => boolean;
}): Promise<{
  deletedMessages: number;
  deletedAttachments: number;
  updatedGroup: boolean;
}> {
  const { conversationId, convData, shouldDeleteUid } = params;
  let deletedMessages = 0;
  let deletedAttachments = 0;
  let updatedGroup = false;

  // 1. Remove matching member docs, group nickname claims, and user index entries
  try {
    const membersSnap = await getDocs(collection(db, 'conversations', conversationId, 'members'));
    const targetMembers = membersSnap.docs.filter((d) => shouldDeleteUid(d.id));
    await runInBatches(targetMembers, 6, async (memberDoc) => {
      const memberData = memberDoc.data() as Record<string, unknown>;
      const nicknameKey =
        typeof memberData.groupNicknameKey === 'string'
          ? memberData.groupNicknameKey.trim()
          : '';
      if (nicknameKey) {
        try {
          await deleteDoc(doc(db, 'conversations', conversationId, 'nicknames', nicknameKey));
        } catch {
          // Ignore missing nickname claim
        }
      }
      try {
        await deleteDoc(memberDoc.ref);
      } catch {
        // Ignore
      }
      try {
        await deleteDoc(doc(db, 'users', memberDoc.id, 'conversations', conversationId));
      } catch {
        // Ignore
      }
    });
  } catch {
    // Continue safely
  }

  // Also scrub any orphaned nickname claims whose userId matches
  try {
    const nicknamesSnap = await getDocs(collection(db, 'conversations', conversationId, 'nicknames'));
    const targetNicknames = nicknamesSnap.docs.filter((d) => {
      const ownerUid = String((d.data() as Record<string, unknown>).userId || '');
      return Boolean(ownerUid) && shouldDeleteUid(ownerUid);
    });
    await runInBatches(targetNicknames, 8, async (d) => {
      await deleteDoc(d.ref);
    });
  } catch {
    // Continue safely
  }

  // 2. Delete all messages authored by removed user(s) and scrub reply quotes referencing them
  const deletedMessageIds = new Set<string>();
  const remainingMessages: RemainingGroupMessageSummary[] = [];

  try {
    const messagesSnap = await getDocs(collection(db, 'conversations', conversationId, 'messages'));
    const toDelete: typeof messagesSnap.docs = [];
    const toScrubReply: typeof messagesSnap.docs = [];

    for (const msgDoc of messagesSnap.docs) {
      const d = msgDoc.data() as Record<string, unknown>;
      const senderId = String(d.senderId || '');
      if (senderId && shouldDeleteUid(senderId)) {
        toDelete.push(msgDoc);
        deletedMessageIds.add(msgDoc.id);
      } else {
        const replyPreview = d.replyToPreview as Record<string, unknown> | undefined;
        const replySenderId = replyPreview ? String(replyPreview.senderId || '') : '';
        const replyToId = String(d.replyToId || '');
        if (
          (replySenderId && shouldDeleteUid(replySenderId)) ||
          (replyToId && deletedMessageIds.has(replyToId))
        ) {
          toScrubReply.push(msgDoc);
        }

        if (!d.deletedAt) {
          const createdAtMs = Date.parse(toIso(d.createdAt));
          remainingMessages.push({
            id: msgDoc.id,
            senderId,
            senderName: String(d.senderName || 'User'),
            body: String(d.body || ''),
            messageType: ((d.messageType as MessageType) || 'text'),
            createdAtMs: Number.isFinite(createdAtMs) ? createdAtMs : 0,
            createdAtRaw: d.createdAt ?? null,
          });
        }
      }
    }

    // Second pass in case a reply appeared before its deleted parent in snapshot order
    if (deletedMessageIds.size > 0) {
      const alreadyQueued = new Set(toScrubReply.map((d) => d.id));
      for (const msgDoc of messagesSnap.docs) {
        if (deletedMessageIds.has(msgDoc.id) || alreadyQueued.has(msgDoc.id)) continue;
        const d = msgDoc.data() as Record<string, unknown>;
        const replyToId = String(d.replyToId || '');
        if (replyToId && deletedMessageIds.has(replyToId)) {
          toScrubReply.push(msgDoc);
        }
      }
    }

    await runInBatches(toDelete, 10, async (msgDoc) => {
      await deleteDoc(msgDoc.ref);
      deletedMessages += 1;
    });

    await runInBatches(toScrubReply, 8, async (msgDoc) => {
      try {
        await updateDoc(msgDoc.ref, {
          replyToId: '',
          replyToPreview: deleteField(),
        });
      } catch {
        // Non-fatal if message already removed
      }
    });
  } catch {
    // Continue safely
  }

  // 3. Delete all attachments (and chunks) uploaded by removed user(s)
  try {
    const attachmentsSnap = await getDocs(
      collection(db, 'conversations', conversationId, 'attachments')
    );
    const targetAtts = attachmentsSnap.docs.filter((d) => {
      const uploaderId = String((d.data() as Record<string, unknown>).uploaderId || '');
      return Boolean(uploaderId) && shouldDeleteUid(uploaderId);
    });
    await runInBatches(targetAtts, 4, async (attDoc) => {
      await deleteAttachmentWithChunks(conversationId, attDoc.id);
      deletedAttachments += 1;
    });
  } catch {
    // Continue safely
  }

  // 4. Delete all reactions, typing indicators, and call signals from removed user(s)
  try {
    const reactionsSnap = await getDocs(collection(db, 'conversations', conversationId, 'reactions'));
    const targetReactions = reactionsSnap.docs.filter((d) => {
      const data = d.data() as Record<string, unknown>;
      const uid = String(data.userId || '');
      const msgId = String(data.messageId || '');
      return (uid && shouldDeleteUid(uid)) || (msgId && deletedMessageIds.has(msgId));
    });
    await runInBatches(targetReactions, 10, async (d) => {
      await deleteDoc(d.ref);
    });
  } catch {
    // Continue safely
  }

  try {
    const typingSnap = await getDocs(collection(db, 'conversations', conversationId, 'typing'));
    const targetTyping = typingSnap.docs.filter((d) => shouldDeleteUid(d.id));
    await runInBatches(targetTyping, 10, async (d) => {
      await deleteDoc(d.ref);
    });
  } catch {
    // Continue safely
  }

  try {
    const callsSnap = await getDocs(collection(db, 'conversations', conversationId, 'calls'));
    const targetCalls = callsSnap.docs.filter((d) => {
      const data = d.data() as Record<string, unknown>;
      const fromUid = String(data.fromUserId || '');
      const targetUid = String(data.targetUserId || '');
      return (fromUid && shouldDeleteUid(fromUid)) || (targetUid && shouldDeleteUid(targetUid));
    });
    await runInBatches(targetCalls, 10, async (d) => {
      await deleteDoc(d.ref);
    });
  } catch {
    // Continue safely
  }

  // 5. Recompute or clear the group's sidebar lastMessage preview if it referenced a deleted user
  const lastSenderId = String(convData.lastMessageSenderId || '');
  const lastMessageId = String(convData.lastMessageId || '');
  if (
    (lastSenderId && shouldDeleteUid(lastSenderId)) ||
    (lastMessageId && deletedMessageIds.has(lastMessageId))
  ) {
    const nextPreview = selectNextGroupLastMessage(remainingMessages);
    const updatePayload: Record<string, unknown> = {
      lastMessageId: nextPreview.lastMessageId,
      lastMessagePreview: nextPreview.lastMessagePreview,
      lastMessageSenderId: nextPreview.lastMessageSenderId,
      lastMessageSenderName: nextPreview.lastMessageSenderName,
      lastMessageType: nextPreview.lastMessageType,
      updatedAt: serverTimestamp(),
    };
    if (nextPreview.lastMessageAt) {
      updatePayload.lastMessageAt = nextPreview.lastMessageAt;
    }
    try {
      await updateDoc(doc(db, 'conversations', conversationId), updatePayload);
      updatedGroup = true;
    } catch {
      // Non-fatal if group was concurrently deleted
    }
  }

  return { deletedMessages, deletedAttachments, updatedGroup };
}

export async function adminRemoveUser(
  targetUid: string,
  actingAdminUid: string
): Promise<void> {
  const tombstone = buildDeletedUserRecordPayload({
    targetUid,
    actingAdminUid,
    reason: 'Account deleted by administrator',
  });

  const path = `users/${targetUid}`;
  try {
    // 1. Write permanent deletion tombstone FIRST so any active session on the user's
    //    device is force-logged out immediately and rules block profile resurrection.
    const deletedRef = doc(db, 'deletedUsers', targetUid);
    const existingTombstone = await getDoc(deletedRef);
    if (!existingTombstone.exists()) {
      await setDoc(deletedRef, {
        ...tombstone,
        deletedAt: serverTimestamp(),
      });
    }

    // Give active client listeners a brief moment to detach cleanly before purging conversations
    await new Promise<void>((resolve) => setTimeout(resolve, 200));

    // 2. Scan ALL conversations across the platform to completely erase:
    //    - Every Direct Message conversation involving targetUid (from BOTH users!)
    //    - Every Group message, attachment, reaction, nickname, reply quote & preview by targetUid
    const allConvsSnap = await getDocs(collection(db, 'conversations'));
    const deletedConvIds = new Set<string>();

    await runInBatches(allConvsSnap.docs, 4, async (convDoc) => {
      const cid = convDoc.id;
      const convData = convDoc.data() as Record<string, unknown>;
      const type = convData.type === 'group' ? 'group' : 'direct';

      if (type === 'direct') {
        const participants = extractDirectParticipantUids({
          conversationId: cid,
          directPairKey: typeof convData.directPairKey === 'string' ? convData.directPairKey : '',
          createdBy: typeof convData.createdBy === 'string' ? convData.createdBy : '',
        });
        let involvesTarget = doesDirectConversationInvolveUser(
          {
            conversationId: cid,
            directPairKey: typeof convData.directPairKey === 'string' ? convData.directPairKey : '',
            memberUids: participants,
            createdBy: typeof convData.createdBy === 'string' ? convData.createdBy : '',
          },
          targetUid
        );
        if (!involvesTarget) {
          try {
            const memberSnap = await getDoc(doc(db, 'conversations', cid, 'members', targetUid));
            involvesTarget = memberSnap.exists();
          } catch {
            involvesTarget = false;
          }
        }
        if (involvesTarget) {
          await purgeEntireConversation(cid, [...participants, targetUid]);
          deletedConvIds.add(cid);
        }
      } else {
        await purgeUserTracesFromGroupConversation({
          conversationId: cid,
          convData,
          shouldDeleteUid: (uid) => uid === targetUid,
        });
      }
    });

    // 3. Remove targetUid from EVERY other user's contacts, blocks, conversation indexes, and incoming calls
    const allUsersSnap = await getDocs(collection(db, 'users'));
    const otherUserIds = allUsersSnap.docs.map((d) => d.id).filter((uid) => uid !== targetUid);

    await runInBatches(otherUserIds, 6, async (otherUid) => {
      try {
        await deleteDoc(doc(db, 'users', otherUid, 'contacts', targetUid));
      } catch {
        // Ignore if not present
      }
      try {
        await deleteDoc(doc(db, 'users', otherUid, 'blocks', targetUid));
      } catch {
        // Ignore if not present
      }
      try {
        const otherConvsSnap = await getDocs(collection(db, 'users', otherUid, 'conversations'));
        await runInBatches(otherConvsSnap.docs, 8, async (idxDoc) => {
          const idxData = idxDoc.data() as Record<string, unknown>;
          const peerUid = String(idxData.peerUserId || '');
          if (deletedConvIds.has(idxDoc.id) || (idxData.type === 'direct' && peerUid === targetUid)) {
            await deleteDoc(idxDoc.ref);
          }
        });
      } catch {
        // Ignore
      }
      try {
        const callsSnap = await getDocs(collection(db, 'users', otherUid, 'incomingCalls'));
        const fromTarget = callsSnap.docs.filter(
          (d) => String((d.data() as Record<string, unknown>).fromUserId || '') === targetUid
        );
        await runInBatches(fromTarget, 8, async (d) => {
          await deleteDoc(d.ref);
        });
      } catch {
        // Ignore
      }
    });

    // 4. Delete all remaining subcollections belonging to targetUid
    const subcollections = ['conversations', 'private', 'contacts', 'blocks', 'incomingCalls'] as const;
    for (const sub of subcollections) {
      const subSnap = await getDocs(collection(db, 'users', targetUid, sub));
      await runInBatches(subSnap.docs, 8, async (d) => {
        await deleteDoc(d.ref);
      });
    }

    // 5. Delete any legacy /admins entry for this UID
    try {
      await deleteDoc(doc(db, 'admins', targetUid));
    } catch {
      // Ignore if none exists
    }

    // 6. Delete the public user profile document
    await deleteDoc(doc(db, 'users', targetUid));

    clearReadOptimizationCaches();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

/**
 * Purges ALL orphaned DMs, group messages, attachments, reactions, contacts, blocks,
 * and sidebar entries left behind by accounts that were previously deleted.
 */
export async function adminPurgeOrphanedUserData(): Promise<OrphanPurgeSummary> {
  let deletedDirectChats = 0;
  let deletedMessages = 0;
  let deletedAttachments = 0;
  let deletedContacts = 0;
  let deletedOrphanIndexes = 0;
  let updatedGroups = 0;

  try {
    const [allUsersSnap, allConvsSnap] = await Promise.all([
      getDocs(collection(db, 'users')),
      getDocs(collection(db, 'conversations')),
    ]);

    const activeUids = new Set<string>(allUsersSnap.docs.map((d) => d.id));
    const isDeletedUid = (uid: string) => Boolean(uid) && !activeUids.has(uid);
    const deletedConvIds = new Set<string>();

    // 1. Clean orphaned Direct Chats & orphaned Group messages/members/previews
    await runInBatches(allConvsSnap.docs, 4, async (convDoc) => {
      const cid = convDoc.id;
      const convData = convDoc.data() as Record<string, unknown>;
      const type = convData.type === 'group' ? 'group' : 'direct';

      if (type === 'direct') {
        let memberUids: string[] = [];
        try {
          const membersSnap = await getDocs(collection(db, 'conversations', cid, 'members'));
          memberUids = membersSnap.docs.map((d) => d.id);
        } catch {
          memberUids = [];
        }

        const participantInput = {
          conversationId: cid,
          directPairKey: typeof convData.directPairKey === 'string' ? convData.directPairKey : '',
          memberUids,
          createdBy: typeof convData.createdBy === 'string' ? convData.createdBy : '',
        };

        if (isDirectConversationOrphaned(participantInput, activeUids)) {
          const participants = extractDirectParticipantUids(participantInput);
          const res = await purgeEntireConversation(cid, participants);
          deletedDirectChats += 1;
          deletedMessages += res.deletedMessages;
          deletedAttachments += res.deletedAttachments;
          deletedConvIds.add(cid);
        }
      } else {
        const res = await purgeUserTracesFromGroupConversation({
          conversationId: cid,
          convData,
          shouldDeleteUid: isDeletedUid,
        });
        deletedMessages += res.deletedMessages;
        deletedAttachments += res.deletedAttachments;
        if (res.updatedGroup) updatedGroups += 1;
      }
    });

    // 2. Clean stale contacts, blocks, sidebar conversation indexes, and call signals for all active users
    const existingConvIds = new Set<string>(
      allConvsSnap.docs.map((d) => d.id).filter((id) => !deletedConvIds.has(id))
    );

    await runInBatches(Array.from(activeUids), 6, async (uid) => {
      try {
        const contactsSnap = await getDocs(collection(db, 'users', uid, 'contacts'));
        const staleContacts = contactsSnap.docs.filter((d) => isDeletedUid(d.id));
        await runInBatches(staleContacts, 8, async (d) => {
          await deleteDoc(d.ref);
          deletedContacts += 1;
        });
      } catch {
        // Continue safely
      }

      try {
        const blocksSnap = await getDocs(collection(db, 'users', uid, 'blocks'));
        const staleBlocks = blocksSnap.docs.filter((d) => isDeletedUid(d.id));
        await runInBatches(staleBlocks, 8, async (d) => {
          await deleteDoc(d.ref);
        });
      } catch {
        // Continue safely
      }

      try {
        const convIndexSnap = await getDocs(collection(db, 'users', uid, 'conversations'));
        const staleIndexes = convIndexSnap.docs.filter((d) => {
          const data = d.data() as Record<string, unknown>;
          const peerUid = String(data.peerUserId || '');
          return (
            !existingConvIds.has(d.id) ||
            (data.type === 'direct' && Boolean(peerUid) && isDeletedUid(peerUid))
          );
        });
        await runInBatches(staleIndexes, 8, async (d) => {
          await deleteDoc(d.ref);
          deletedOrphanIndexes += 1;
        });
      } catch {
        // Continue safely
      }

      try {
        const callsSnap = await getDocs(collection(db, 'users', uid, 'incomingCalls'));
        const staleCalls = callsSnap.docs.filter((d) => {
          const fromUid = String((d.data() as Record<string, unknown>).fromUserId || '');
          return isDeletedUid(fromUid);
        });
        await runInBatches(staleCalls, 8, async (d) => {
          await deleteDoc(d.ref);
        });
      } catch {
        // Continue safely
      }
    });

    clearReadOptimizationCaches();

    return {
      deletedDirectChats,
      deletedMessages,
      deletedAttachments,
      deletedContacts,
      deletedOrphanIndexes,
      updatedGroups,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, 'conversations');
  }
}

export async function adminDeleteGroup(conversationId: string): Promise<void> {
  const path = `conversations/${conversationId}`;
  try {
    await purgeEntireConversation(conversationId);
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
