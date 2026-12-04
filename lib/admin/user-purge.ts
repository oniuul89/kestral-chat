import type { MessageType } from '@/types/messaging';

export interface DirectConversationParticipantInput {
  conversationId: string;
  directPairKey?: string | null;
  memberUids?: string[];
  createdBy?: string | null;
}

/**
 * Extracts every unique participant UID associated with a direct conversation
 * from `directPairKey` (`uidA:uidB`), its `dm_{uidA}_{uidB}` ID, and any remaining member docs.
 */
export function extractDirectParticipantUids(
  input: DirectConversationParticipantInput
): string[] {
  const uids = new Set<string>();

  if (typeof input.directPairKey === 'string' && input.directPairKey.trim()) {
    for (const part of input.directPairKey.split(':')) {
      const cleaned = part.trim();
      if (cleaned) uids.add(cleaned);
    }
  }

  if (Array.isArray(input.memberUids)) {
    for (const uid of input.memberUids) {
      const cleaned = uid.trim();
      if (cleaned) uids.add(cleaned);
    }
  }

  // Fallback for dm_{uidA}_{uidB} when directPairKey is missing
  if (uids.size < 2 && input.conversationId.startsWith('dm_')) {
    const rest = input.conversationId.slice(3);
    const parts = rest.split('_').filter(Boolean);
    if (parts.length === 2) {
      uids.add(parts[0]);
      uids.add(parts[1]);
    }
  }

  if (uids.size === 0 && typeof input.createdBy === 'string' && input.createdBy.trim()) {
    uids.add(input.createdBy.trim());
  }

  return Array.from(uids);
}

/**
 * Returns true if a direct conversation belongs to `targetUid`.
 */
export function doesDirectConversationInvolveUser(
  input: DirectConversationParticipantInput,
  targetUid: string
): boolean {
  const cleanTarget = targetUid.trim();
  if (!cleanTarget) return false;
  const participants = extractDirectParticipantUids(input);
  if (participants.includes(cleanTarget)) return true;
  if (input.conversationId.startsWith('dm_')) {
    return (
      input.conversationId.includes(`_${cleanTarget}_`) ||
      input.conversationId.endsWith(`_${cleanTarget}`) ||
      input.conversationId.startsWith(`dm_${cleanTarget}_`)
    );
  }
  return false;
}

/**
 * Returns true when a direct conversation references at least one participant
 * whose `/users/{uid}` account no longer exists (i.e. deleted account).
 */
export function isDirectConversationOrphaned(
  input: DirectConversationParticipantInput,
  activeUids: Set<string>
): boolean {
  const participants = extractDirectParticipantUids(input);
  if (participants.length === 0) return true;
  if (participants.some((uid) => !activeUids.has(uid))) return true;
  if (participants.length < 2) return true;
  return false;
}

export interface RemainingGroupMessageSummary {
  id: string;
  senderId: string;
  senderName: string;
  body: string;
  messageType: MessageType;
  createdAtMs: number;
  createdAtRaw: unknown;
}

export interface GroupLastMessageUpdate {
  lastMessageId: string;
  lastMessagePreview: string;
  lastMessageSenderId: string;
  lastMessageSenderName: string;
  lastMessageType: MessageType;
  lastMessageAt?: unknown;
}

function buildMessagePreviewText(body: string, messageType: MessageType): string {
  const trimmed = body.trim();
  if (trimmed) return trimmed.slice(0, 240);
  if (messageType === 'image') return 'Photo';
  if (messageType === 'audio') return 'Voice message';
  if (messageType === 'file') return 'Attachment';
  return '';
}

/**
 * Computes the replacement `lastMessage*` fields for a group conversation after
 * purging a deleted user's messages.
 */
export function selectNextGroupLastMessage(
  remainingMessages: RemainingGroupMessageSummary[]
): GroupLastMessageUpdate {
  if (remainingMessages.length === 0) {
    return {
      lastMessageId: '',
      lastMessagePreview: '',
      lastMessageSenderId: '',
      lastMessageSenderName: '',
      lastMessageType: 'text',
    };
  }

  let newest = remainingMessages[0];
  for (let i = 1; i < remainingMessages.length; i += 1) {
    if (remainingMessages[i].createdAtMs > newest.createdAtMs) {
      newest = remainingMessages[i];
    }
  }

  const update: GroupLastMessageUpdate = {
    lastMessageId: newest.id.slice(0, 128),
    lastMessagePreview: buildMessagePreviewText(newest.body, newest.messageType),
    lastMessageSenderId: newest.senderId.slice(0, 128),
    lastMessageSenderName: newest.senderName.trim().slice(0, 60) || 'User',
    lastMessageType: newest.messageType,
  };

  if (newest.createdAtRaw) {
    update.lastMessageAt = newest.createdAtRaw;
  }

  return update;
}

/**
 * Determines whether a direct conversation should be hidden immediately in the
 * sidebar because its peer account no longer exists in `/users`.
 */
export function shouldHideDirectConversationForMissingPeer(params: {
  type: 'direct' | 'group';
  peerUserId: string;
  missingPeerIds: Set<string>;
}): boolean {
  if (params.type !== 'direct') return false;
  if (!params.peerUserId) return false;
  return params.missingPeerIds.has(params.peerUserId);
}

export interface OrphanPurgeSummary {
  deletedDirectChats: number;
  deletedMessages: number;
  deletedAttachments: number;
  deletedContacts: number;
  deletedOrphanIndexes: number;
  updatedGroups: number;
}
