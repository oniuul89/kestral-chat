import test from 'node:test';
import assert from 'node:assert/strict';
import {
  collectAutoContactCandidatesFromConversations,
  collectAutoContactCandidatesFromMessages,
  collectOutgoingMessageContactTargets,
  shouldAutoAddContact,
} from './auto-contacts';
import type { ConversationSummary } from '@/types/messaging';

function makeDirectConv(
  id: string,
  peerId: string,
  hasMessage: boolean
): Pick<ConversationSummary, 'type' | 'peerUser' | 'lastMessage' | 'members'> {
  return {
    type: 'direct',
    peerUser: {
      id: peerId,
      username: `user_${peerId}`,
      displayName: `User ${peerId}`,
      avatarUrl: null,
      bio: '',
      lastSeenAt: null,
      isOnline: true,
    },
    members: [
      {
        userId: 'me',
        username: 'me',
        displayName: 'Me',
        avatarUrl: null,
        bio: '',
        role: 'member',
        isOnline: true,
        lastSeenAt: null,
        lastReadAt: null,
      },
      {
        userId: peerId,
        username: `user_${peerId}`,
        displayName: `User ${peerId}`,
        avatarUrl: null,
        bio: '',
        role: 'member',
        isOnline: true,
        lastSeenAt: null,
        lastReadAt: null,
      },
    ],
    lastMessage: hasMessage
      ? {
          id: `msg-${id}`,
          senderId: peerId,
          senderName: `User ${peerId}`,
          messageType: 'text',
          body: 'Hello!',
          createdAt: '2026-11-28T10:00:00.000Z',
          deletedAt: null,
        }
      : null,
  };
}

test('shouldAutoAddContact excludes self, existing contacts, blocked users, and dismissed users on passive sync', () => {
  const existing = new Set(['saved-1']);
  const blocked = new Set(['blocked-1']);
  const dismissed = new Set(['removed-1']);

  assert.equal(
    shouldAutoAddContact({
      currentUserId: 'me',
      candidateUserId: 'me',
      existingContactIds: existing,
      blockedUserIds: blocked,
      dismissedUserIds: dismissed,
    }),
    false
  );

  assert.equal(
    shouldAutoAddContact({
      currentUserId: 'me',
      candidateUserId: 'saved-1',
      existingContactIds: existing,
      blockedUserIds: blocked,
      dismissedUserIds: dismissed,
    }),
    false
  );

  assert.equal(
    shouldAutoAddContact({
      currentUserId: 'me',
      candidateUserId: 'blocked-1',
      existingContactIds: existing,
      blockedUserIds: blocked,
      dismissedUserIds: dismissed,
      forceOnActiveInteraction: true,
    }),
    false
  );

  assert.equal(
    shouldAutoAddContact({
      currentUserId: 'me',
      candidateUserId: 'removed-1',
      existingContactIds: existing,
      blockedUserIds: blocked,
      dismissedUserIds: dismissed,
      forceOnActiveInteraction: false,
    }),
    false
  );

  assert.equal(
    shouldAutoAddContact({
      currentUserId: 'me',
      candidateUserId: 'removed-1',
      existingContactIds: existing,
      blockedUserIds: blocked,
      dismissedUserIds: dismissed,
      forceOnActiveInteraction: true,
    }),
    true
  );

  assert.equal(
    shouldAutoAddContact({
      currentUserId: 'me',
      candidateUserId: 'peer-fresh',
      existingContactIds: existing,
      blockedUserIds: blocked,
      dismissedUserIds: dismissed,
    }),
    true
  );
});

test('collectAutoContactCandidatesFromConversations includes DM peers with messages and group message senders', () => {
  const conversations = [
    makeDirectConv('c1', 'alice', true),
    makeDirectConv('c2', 'bob-empty', false),
    makeDirectConv('c3', 'charlie-saved', true),
    makeDirectConv('c4', 'dave-blocked', true),
    makeDirectConv('c5', 'eve-dismissed', true),
    {
      type: 'group' as const,
      peerUser: null,
      members: [],
      lastMessage: {
        id: 'gm-1',
        senderId: 'frank-group',
        senderName: 'Frank',
        messageType: 'text' as const,
        body: 'Hey team',
        createdAt: '2026-11-28T11:00:00.000Z',
        deletedAt: null,
      },
    },
    {
      type: 'group' as const,
      peerUser: null,
      members: [],
      lastMessage: {
        id: 'gm-2',
        senderId: 'sys-user',
        senderName: 'System',
        messageType: 'system' as const,
        body: 'Group created',
        createdAt: '2026-11-28T11:01:00.000Z',
        deletedAt: null,
      },
    },
  ];

  const result = collectAutoContactCandidatesFromConversations({
    currentUserId: 'me',
    conversations,
    existingContactIds: new Set(['charlie-saved']),
    blockedUserIds: new Set(['dave-blocked']),
    dismissedUserIds: new Set(['eve-dismissed']),
  });

  assert.deepEqual(result.sort(), ['alice', 'frank-group']);
});

test('collectAutoContactCandidatesFromMessages deduplicates non-system senders and filters self/blocked', () => {
  const result = collectAutoContactCandidatesFromMessages({
    currentUserId: 'me',
    messages: [
      { senderId: 'me', messageType: 'text' },
      { senderId: 'u1', messageType: 'text' },
      { senderId: 'u1', messageType: 'image' },
      { senderId: 'u2', messageType: 'audio' },
      { senderId: 'u3', messageType: 'system' },
      { senderId: 'blocked', messageType: 'text' },
    ],
    existingContactIds: new Set(),
    blockedUserIds: new Set(['blocked']),
  });

  assert.deepEqual(result.sort(), ['u1', 'u2']);
});

test('collectOutgoingMessageContactTargets resolves DM peers and active group members on send', () => {
  const dmTargets = collectOutgoingMessageContactTargets({
    currentUserId: 'me',
    conversation: makeDirectConv('c1', 'alice', false),
    existingContactIds: new Set(),
    blockedUserIds: new Set(),
  });
  assert.deepEqual(dmTargets, ['alice']);

  const groupTargets = collectOutgoingMessageContactTargets({
    currentUserId: 'me',
    conversation: {
      type: 'group',
      peerUser: null,
      members: [
        {
          userId: 'me',
          username: 'me',
          displayName: 'Me',
          avatarUrl: null,
          bio: '',
          role: 'owner',
          isOnline: true,
          lastSeenAt: null,
          lastReadAt: null,
        },
        {
          userId: 'g1',
          username: 'g1',
          displayName: 'G1',
          avatarUrl: null,
          bio: '',
          role: 'member',
          isOnline: true,
          lastSeenAt: null,
          lastReadAt: null,
        },
        {
          userId: 'g2',
          username: 'g2',
          displayName: 'G2',
          avatarUrl: null,
          bio: '',
          role: 'member',
          isOnline: false,
          lastSeenAt: null,
          lastReadAt: null,
        },
      ],
    },
    existingContactIds: new Set(['g1']),
    blockedUserIds: new Set(),
  });
  assert.deepEqual(groupTargets, ['g2']);
});
