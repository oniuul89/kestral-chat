import type { ConversationSummary, MessageItem } from '@/types/messaging';

const STORAGE_KEY_PREFIX = 'kestrel_dismissed_auto_contacts_v1:';

export interface AutoContactTargetParams {
  currentUserId: string;
  candidateUserId: string | null | undefined;
  existingContactIds: ReadonlySet<string>;
  blockedUserIds: ReadonlySet<string>;
  dismissedUserIds?: ReadonlySet<string>;
  /**
   * Set to true on an explicit live interaction (sending a message, receiving a
   * new message, or initiating/receiving a call) so a previously removed contact
   * is saved again when the user actively talks with them.
   */
  forceOnActiveInteraction?: boolean;
}

/**
 * Pure predicate deciding whether `candidateUserId` should be automatically
 * added to `currentUserId`'s saved contacts.
 */
export function shouldAutoAddContact(params: AutoContactTargetParams): boolean {
  const {
    currentUserId,
    candidateUserId,
    existingContactIds,
    blockedUserIds,
    dismissedUserIds,
    forceOnActiveInteraction = false,
  } = params;

  const targetId = (candidateUserId ?? '').trim();
  if (!currentUserId || !targetId) return false;
  if (targetId === currentUserId) return false;
  if (existingContactIds.has(targetId)) return false;
  if (blockedUserIds.has(targetId)) return false;
  if (!forceOnActiveInteraction && dismissedUserIds?.has(targetId)) return false;

  return true;
}

export interface CollectConversationAutoContactsParams {
  currentUserId: string;
  conversations: Pick<ConversationSummary, 'type' | 'peerUser' | 'lastMessage' | 'members'>[];
  existingContactIds: ReadonlySet<string>;
  blockedUserIds: ReadonlySet<string>;
  dismissedUserIds?: ReadonlySet<string>;
}

/**
 * Extracts all unique user IDs from existing conversations where communication
 * has actually taken place:
 * - Direct chats that have at least one message (`Boolean(conv.lastMessage)`).
 * - Group chats where another member sent the latest non-system message.
 */
export function collectAutoContactCandidatesFromConversations(
  params: CollectConversationAutoContactsParams
): string[] {
  const {
    currentUserId,
    conversations,
    existingContactIds,
    blockedUserIds,
    dismissedUserIds,
  } = params;

  const candidates = new Set<string>();

  for (const conv of conversations) {
    if (!conv.lastMessage) continue;

    if (conv.type === 'direct') {
      const peerId =
        conv.peerUser?.id ||
        conv.members.find((m) => m.userId !== currentUserId)?.userId ||
        '';
      if (
        shouldAutoAddContact({
          currentUserId,
          candidateUserId: peerId,
          existingContactIds,
          blockedUserIds,
          dismissedUserIds,
          forceOnActiveInteraction: false,
        })
      ) {
        candidates.add(peerId);
      }
    } else if (conv.type === 'group') {
      const senderId = conv.lastMessage.senderId;
      if (
        conv.lastMessage.messageType !== 'system' &&
        shouldAutoAddContact({
          currentUserId,
          candidateUserId: senderId,
          existingContactIds,
          blockedUserIds,
          dismissedUserIds,
          forceOnActiveInteraction: false,
        })
      ) {
        candidates.add(senderId);
      }
    }
  }

  return Array.from(candidates);
}

export interface CollectMessageSenderCandidatesParams {
  currentUserId: string;
  messages: Pick<MessageItem, 'senderId' | 'messageType'>[];
  existingContactIds: ReadonlySet<string>;
  blockedUserIds: ReadonlySet<string>;
  dismissedUserIds?: ReadonlySet<string>;
}

/**
 * Extracts unique non-system senders from a loaded conversation's message list
 * (e.g., people actively chatting in a group conversation).
 */
export function collectAutoContactCandidatesFromMessages(
  params: CollectMessageSenderCandidatesParams
): string[] {
  const {
    currentUserId,
    messages,
    existingContactIds,
    blockedUserIds,
    dismissedUserIds,
  } = params;

  const candidates = new Set<string>();
  for (const msg of messages) {
    if (msg.messageType === 'system') continue;
    if (
      shouldAutoAddContact({
        currentUserId,
        candidateUserId: msg.senderId,
        existingContactIds,
        blockedUserIds,
        dismissedUserIds,
        forceOnActiveInteraction: false,
      })
    ) {
      candidates.add(msg.senderId);
    }
  }
  return Array.from(candidates);
}

/**
 * Resolves the target peer user IDs to auto-save when the current user sends or
 * forwards a message into `conversation`.
 * - For direct chats: returns the peer user.
 * - For group chats: returns active speakers from `recentMessages` (or members
 *   if it's a compact group of <= 12 members) so everyone you actively talk with
 *   is saved automatically.
 */
export function collectOutgoingMessageContactTargets(params: {
  currentUserId: string;
  conversation: Pick<ConversationSummary, 'type' | 'peerUser' | 'members'> | null | undefined;
  recentMessages?: Pick<MessageItem, 'senderId' | 'messageType'>[];
  existingContactIds: ReadonlySet<string>;
  blockedUserIds: ReadonlySet<string>;
}): string[] {
  const {
    currentUserId,
    conversation,
    recentMessages = [],
    existingContactIds,
    blockedUserIds,
  } = params;

  if (!conversation) return [];

  const rawTargets = new Set<string>();
  if (conversation.type === 'direct') {
    const peerId =
      conversation.peerUser?.id ||
      conversation.members.find((m) => m.userId !== currentUserId)?.userId ||
      '';
    if (peerId) rawTargets.add(peerId);
  } else {
    for (const msg of recentMessages) {
      if (msg.messageType !== 'system' && msg.senderId && msg.senderId !== currentUserId) {
        rawTargets.add(msg.senderId);
      }
    }
    if (conversation.members.length <= 12) {
      for (const m of conversation.members) {
        if (m.userId && m.userId !== currentUserId) {
          rawTargets.add(m.userId);
        }
      }
    }
  }

  const eligible: string[] = [];
  for (const targetId of rawTargets) {
    if (
      shouldAutoAddContact({
        currentUserId,
        candidateUserId: targetId,
        existingContactIds,
        blockedUserIds,
        forceOnActiveInteraction: true,
      })
    ) {
      eligible.push(targetId);
    }
  }
  return eligible;
}

export function loadDismissedAutoContacts(uid: string): Set<string> {
  if (!uid || typeof window === 'undefined') return new Set();
  try {
    const raw = window.localStorage.getItem(`${STORAGE_KEY_PREFIX}${uid}`);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((v): v is string => typeof v === 'string' && v.length > 0));
  } catch {
    return new Set();
  }
}

function saveDismissedAutoContacts(uid: string, set: Set<string>): void {
  if (!uid || typeof window === 'undefined') return;
  try {
    const bounded = Array.from(set).slice(-300);
    window.localStorage.setItem(`${STORAGE_KEY_PREFIX}${uid}`, JSON.stringify(bounded));
  } catch {
    // Ignore storage quota or private-mode failures
  }
}

export function markAutoContactDismissed(uid: string, contactUserId: string): Set<string> {
  const next = loadDismissedAutoContacts(uid);
  if (contactUserId) {
    next.add(contactUserId);
    saveDismissedAutoContacts(uid, next);
  }
  return next;
}

export function clearAutoContactDismissed(uid: string, contactUserId: string): Set<string> {
  const next = loadDismissedAutoContacts(uid);
  if (contactUserId && next.delete(contactUserId)) {
    saveDismissedAutoContacts(uid, next);
  }
  return next;
}
