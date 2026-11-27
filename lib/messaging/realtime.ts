import type {
  ConversationMemberItem,
  MessageDeliveryStatus,
  MessageItem,
} from '@/types/messaging';

export const CALL_SIGNAL_MAX_AGE_MS = 45_000;

export interface QueuedCallSignal {
  id: string;
  conversationId: string;
  fromUserId: string;
  fromDisplayName: string;
  fromAvatarUrl: string | null;
  signal: Record<string, unknown>;
  receivedAt: number;
}

/**
 * Merges Firestore snapshot messages with local in-flight optimistic messages
 * and failed messages without flicker or duplicates.
 *
 * When Firestore emits a snapshot (including local pending writes via
 * includeMetadataChanges), any optimistic entry whose `clientMessageId` is now
 * present in `serverMessages` is seamlessly replaced by the server/cached copy.
 */
export function mergeMessagesWithOptimistic(
  serverMessages: MessageItem[],
  optimisticMessages: MessageItem[],
  failedMessages: MessageItem[]
): MessageItem[] {
  const seenClientIds = new Set<string>();
  const seenIds = new Set<string>();
  const merged: MessageItem[] = [];

  for (const msg of serverMessages) {
    if (seenIds.has(msg.id)) continue;
    seenIds.add(msg.id);
    if (msg.clientMessageId) {
      seenClientIds.add(msg.clientMessageId);
    }
    merged.push(msg);
  }

  for (const opt of optimisticMessages) {
    if (opt.clientMessageId && seenClientIds.has(opt.clientMessageId)) {
      continue;
    }
    if (seenIds.has(opt.id)) continue;
    seenIds.add(opt.id);
    if (opt.clientMessageId) {
      seenClientIds.add(opt.clientMessageId);
    }
    merged.push(opt);
  }

  for (const failed of failedMessages) {
    if (failed.clientMessageId && seenClientIds.has(failed.clientMessageId)) {
      continue;
    }
    if (seenIds.has(failed.id)) continue;
    seenIds.add(failed.id);
    merged.push(failed);
  }

  return merged;
}

/**
 * Finds the ID of the newest message sent by someone other than `currentUserId`.
 */
export function getLatestIncomingMessageId(
  messages: Pick<MessageItem, 'id' | 'senderId'>[],
  currentUserId: string
): string | null {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const msg = messages[i];
    if (msg && msg.senderId !== currentUserId) {
      return msg.id;
    }
  }
  return null;
}

/**
 * Guards against the infinite read-receipt write loop:
 * Returns true ONLY when the tab is visible and there is a new incoming message
 * (or an explicit unread flag) that has not yet been acknowledged.
 */
export function shouldMarkConversationRead(params: {
  latestIncomingMsgId: string | null;
  lastMarkedMsgId: string | null | undefined;
  isDocumentVisible: boolean;
  forceUnread?: boolean;
}): boolean {
  if (!params.isDocumentVisible) return false;
  if (params.forceUnread) return true;
  if (!params.latestIncomingMsgId) return false;
  return params.latestIncomingMsgId !== params.lastMarkedMsgId;
}

/**
 * Produces a deterministic subscription key for conversation IDs so reordering
 * conversations in the sidebar (whenever a new message arrives) NEVER tears
 * down and re-subscribes WebRTC call listeners.
 */
export function buildStableConversationIdsKey(conversationIds: string[]): string {
  const unique = Array.from(new Set(conversationIds.filter(Boolean)));
  unique.sort();
  return unique.join(',');
}

/**
 * Serializes an RTCIceCandidate into a plain Firestore-safe object with zero
 * `undefined` properties (Firestore setDoc rejects objects containing undefined).
 */
export function serializeIceCandidate(
  cand: Pick<RTCIceCandidateInit, 'candidate' | 'sdpMid' | 'sdpMLineIndex' | 'usernameFragment'>
): Record<string, string | number | null> {
  const out: Record<string, string | number | null> = {
    candidate: typeof cand.candidate === 'string' ? cand.candidate : '',
  };
  if (cand.sdpMid !== undefined) {
    out.sdpMid = cand.sdpMid;
  }
  if (typeof cand.sdpMLineIndex === 'number' && Number.isFinite(cand.sdpMLineIndex)) {
    out.sdpMLineIndex = cand.sdpMLineIndex;
  }
  if (typeof cand.usernameFragment === 'string') {
    out.usernameFragment = cand.usernameFragment;
  }
  return out;
}

/**
 * Extracts one or more RTCIceCandidateInit entries from a signaling payload.
 * Supports both legacy single `candidate` and fast batched `candidates` arrays.
 */
export function extractIceCandidates(
  signal: Record<string, unknown>
): RTCIceCandidateInit[] {
  const results: RTCIceCandidateInit[] = [];
  if (Array.isArray(signal.candidates)) {
    for (const item of signal.candidates) {
      if (item && typeof item === 'object') {
        results.push(item as RTCIceCandidateInit);
      }
    }
  }
  if (signal.candidate && typeof signal.candidate === 'object') {
    results.push(signal.candidate as RTCIceCandidateInit);
  }
  return results;
}

/**
 * Checks whether an incoming call signal is fresh enough to ring (filters out
 * stale offers left behind from disconnected or previous sessions).
 */
export function isCallSignalFresh(
  createdAtMs: number | null | undefined,
  nowMs: number = Date.now(),
  maxAgeMs: number = CALL_SIGNAL_MAX_AGE_MS
): boolean {
  if (createdAtMs === null || createdAtMs === undefined || !Number.isFinite(createdAtMs)) {
    // Pending serverTimestamp on brand new signal -> treat as fresh
    return true;
  }
  return nowMs - createdAtMs <= maxAgeMs;
}

/**
 * Computes delivery tick status (`sent` | `delivered` | `read`) for the sidebar's
 * lastMessage preview based on conversation member watermarks.
 */
export function computeSidebarLastMessageStatus(
  senderId: string,
  lastMessageCreatedAt: string,
  members: Array<
    Pick<ConversationMemberItem, 'userId' | 'lastReadAt'> & {
      lastDeliveredAt?: string | null;
    }
  >,
  hasPendingWrites = false
): MessageDeliveryStatus {
  if (hasPendingWrites) return 'sending';
  const others = members.filter((m) => m.userId !== senderId);
  if (others.length === 0) return 'sent';

  const msgMs = new Date(lastMessageCreatedAt).getTime();
  if (!Number.isFinite(msgMs)) return 'sent';

  let readCount = 0;
  let deliveredCount = 0;
  for (const m of others) {
    const readMs = m.lastReadAt ? new Date(m.lastReadAt).getTime() : NaN;
    const delivMs = m.lastDeliveredAt ? new Date(m.lastDeliveredAt).getTime() : NaN;
    const isRead = Number.isFinite(readMs) && readMs >= msgMs;
    const isDelivered = isRead || (Number.isFinite(delivMs) && delivMs >= msgMs);
    if (isRead) readCount += 1;
    if (isDelivered) deliveredCount += 1;
  }

  if (readCount >= others.length) return 'read';
  if (deliveredCount > 0) return 'delivered';
  return 'sent';
}

export type WorkspaceTabKind = 'chats' | 'groups' | 'contacts' | 'settings' | 'admin';

/**
 * Resolves which conversation should be rendered in the active workspace pane
 * for the current navigation tab.
 *
 * - In `chats` (Inbox), returns the selected inbox conversation (direct or group).
 * - In `groups`, ONLY returns a `group` conversation matching `activeGroupId`,
 *   ensuring direct messages never bleed into the Groups view.
 * - In non-chat tabs (`contacts`, `settings`, `admin`), returns `null`.
 */
export function resolveVisibleConversation<
  T extends { id: string; type: 'direct' | 'group' },
>(params: {
  conversations: T[];
  navTab: WorkspaceTabKind;
  activeInboxId: string | null;
  activeGroupId: string | null;
}): T | null {
  const { conversations, navTab, activeInboxId, activeGroupId } = params;
  if (navTab === 'chats') {
    if (!activeInboxId) return null;
    return conversations.find((c) => c.id === activeInboxId) ?? null;
  }
  if (navTab === 'groups') {
    if (!activeGroupId) return null;
    return conversations.find((c) => c.id === activeGroupId && c.type === 'group') ?? null;
  }
  return null;
}

/**
 * Reconciles the selected group conversation ID against the latest snapshot.
 * Keeps the selection only if it still exists and is a group conversation;
 * never falls back to a direct message.
 */
export function reconcileActiveGroupId<
  T extends { id: string; type: 'direct' | 'group' },
>(conversations: T[], currentGroupId: string | null): string | null {
  if (!currentGroupId) return null;
  return conversations.some((c) => c.id === currentGroupId && c.type === 'group')
    ? currentGroupId
    : null;
}

