import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildStableConversationIdsKey,
  computeSidebarLastMessageStatus,
  extractIceCandidates,
  getLatestIncomingMessageId,
  isCallSignalFresh,
  mergeMessagesWithOptimistic,
  reconcileActiveGroupId,
  resolveVisibleConversation,
  serializeIceCandidate,
  shouldMarkConversationRead,
} from './realtime';
import type { MessageItem } from '@/types/messaging';

function makeMsg(overrides: Partial<MessageItem>): MessageItem {
  return {
    id: overrides.id ?? 'msg-1',
    conversationId: 'conv-1',
    senderId: overrides.senderId ?? 'user-a',
    senderName: 'Alice',
    senderUsername: 'alice',
    senderAvatarUrl: null,
    clientMessageId: overrides.clientMessageId ?? 'cid-1',
    messageType: 'text',
    body: overrides.body ?? 'Hello',
    replyToId: null,
    replyTo: null,
    forwardedFromId: null,
    attachments: [],
    reactions: [],
    receipts: [],
    status: overrides.status ?? 'sent',
    createdAt: overrides.createdAt ?? '2026-11-26T10:00:00.000Z',
    editedAt: null,
    deletedAt: null,
  };
}

test('mergeMessagesWithOptimistic keeps pending optimistic messages until server catches up', () => {
  const server = [makeMsg({ id: 's1', clientMessageId: 'c1', body: 'First' })];
  const optimistic = [
    makeMsg({ id: 'opt-c2', clientMessageId: 'c2', body: 'Instant second', status: 'sending' }),
  ];
  const merged = mergeMessagesWithOptimistic(server, optimistic, []);
  assert.equal(merged.length, 2);
  assert.equal(merged[1].id, 'opt-c2');
  assert.equal(merged[1].status, 'sending');
});

test('mergeMessagesWithOptimistic deduplicates seamlessly once Firestore reflects clientMessageId', () => {
  const server = [
    makeMsg({ id: 's1', clientMessageId: 'c1', body: 'First' }),
    makeMsg({ id: 's2', clientMessageId: 'c2', body: 'Instant second', status: 'sent' }),
  ];
  const optimistic = [
    makeMsg({ id: 'opt-c2', clientMessageId: 'c2', body: 'Instant second', status: 'sending' }),
  ];
  const merged = mergeMessagesWithOptimistic(server, optimistic, []);
  assert.equal(merged.length, 2);
  assert.equal(merged[1].id, 's2');
  assert.equal(merged[1].status, 'sent');
});

test('shouldMarkConversationRead prevents infinite read-receipt loops', () => {
  const msgs = [
    makeMsg({ id: 'm1', senderId: 'peer' }),
    makeMsg({ id: 'm2', senderId: 'me' }),
  ];
  const latestIncoming = getLatestIncomingMessageId(msgs, 'me');
  assert.equal(latestIncoming, 'm1');

  // First time seeing m1 while visible -> mark read
  assert.equal(
    shouldMarkConversationRead({
      latestIncomingMsgId: latestIncoming,
      lastMarkedMsgId: null,
      isDocumentVisible: true,
    }),
    true
  );

  // Subsequent snapshot (e.g. members/reactions update) with same m1 -> MUST return false
  assert.equal(
    shouldMarkConversationRead({
      latestIncomingMsgId: latestIncoming,
      lastMarkedMsgId: 'm1',
      isDocumentVisible: true,
    }),
    false
  );

  // Hidden tab -> do not mark read
  assert.equal(
    shouldMarkConversationRead({
      latestIncomingMsgId: 'm3',
      lastMarkedMsgId: 'm1',
      isDocumentVisible: false,
    }),
    false
  );

  // New incoming message m3 while visible -> mark read
  assert.equal(
    shouldMarkConversationRead({
      latestIncomingMsgId: 'm3',
      lastMarkedMsgId: 'm1',
      isDocumentVisible: true,
    }),
    true
  );
});

test('buildStableConversationIdsKey stays identical when sidebar order changes', () => {
  const k1 = buildStableConversationIdsKey(['conv_b', 'conv_a', 'conv_c']);
  const k2 = buildStableConversationIdsKey(['conv_c', 'conv_b', 'conv_a']);
  assert.equal(k1, k2);
  assert.equal(k1, 'conv_a,conv_b,conv_c');
});

test('extractIceCandidates handles both batched candidates array and single candidate', () => {
  const batched = extractIceCandidates({
    kind: 'ice-candidate',
    candidates: [
      { candidate: 'cand-1', sdpMid: '0' },
      { candidate: 'cand-2', sdpMid: '0' },
    ],
  });
  assert.equal(batched.length, 2);
  assert.equal(batched[0].candidate, 'cand-1');

  const single = extractIceCandidates({
    kind: 'ice-candidate',
    candidate: { candidate: 'cand-solo', sdpMid: '0' },
  });
  assert.equal(single.length, 1);
  assert.equal(single[0].candidate, 'cand-solo');
});

test('isCallSignalFresh rejects stale call offers older than maxAgeMs', () => {
  const now = 1_700_000_000_000;
  assert.equal(isCallSignalFresh(now - 5_000, now, 45_000), true);
  assert.equal(isCallSignalFresh(now - 60_000, now, 45_000), false);
  assert.equal(isCallSignalFresh(null, now, 45_000), true);
});

test('computeSidebarLastMessageStatus reflects sending, sent, delivered, and read', () => {
  const msgTime = '2026-11-26T10:00:00.000Z';
  assert.equal(
    computeSidebarLastMessageStatus('me', msgTime, [{ userId: 'peer', lastReadAt: null }], true),
    'sending'
  );
  assert.equal(
    computeSidebarLastMessageStatus(
      'me',
      msgTime,
      [{ userId: 'peer', lastReadAt: null, lastDeliveredAt: null }],
      false
    ),
    'sent'
  );
  assert.equal(
    computeSidebarLastMessageStatus(
      'me',
      msgTime,
      [{ userId: 'peer', lastReadAt: null, lastDeliveredAt: '2026-11-26T10:00:01.000Z' }],
      false
    ),
    'delivered'
  );
  assert.equal(
    computeSidebarLastMessageStatus(
      'me',
      msgTime,
      [{ userId: 'peer', lastReadAt: '2026-11-26T10:00:02.000Z', lastDeliveredAt: null }],
      false
    ),
    'read'
  );
});

test('serializeIceCandidate strips undefined fields and keeps valid Firestore-safe values', () => {
  const sanitized = serializeIceCandidate({
    candidate: 'candidate:1 1 udp 2122260223 192.168.1.5 50000 typ host',
    sdpMid: '0',
    sdpMLineIndex: 0,
    usernameFragment: undefined,
  });
  assert.ok(sanitized);
  assert.equal(sanitized.candidate, 'candidate:1 1 udp 2122260223 192.168.1.5 50000 typ host');
  assert.equal(sanitized.sdpMid, '0');
  assert.equal(sanitized.sdpMLineIndex, 0);
  assert.equal('usernameFragment' in sanitized, false);
  assert.equal(Object.values(sanitized).includes(undefined), false);

  const endOfCandidates = serializeIceCandidate({
    candidate: '',
    sdpMid: undefined,
    sdpMLineIndex: undefined,
    usernameFragment: undefined,
  });
  assert.deepEqual(endOfCandidates, { candidate: '' });
});

test('resolveVisibleConversation never displays direct chats inside the Groups tab', () => {
  const conversations = [
    { id: 'direct-1', type: 'direct' as const, title: 'CinePie Bangla' },
    { id: 'group-1', type: 'group' as const, title: 'Design Team' },
  ];

  // Inbox shows the active direct chat
  assert.equal(
    resolveVisibleConversation({
      conversations,
      navTab: 'chats',
      activeInboxId: 'direct-1',
      activeGroupId: null,
    })?.id,
    'direct-1'
  );

  // Switching to Groups while a direct chat is open in Inbox MUST show null (not the direct chat)
  assert.equal(
    resolveVisibleConversation({
      conversations,
      navTab: 'groups',
      activeInboxId: 'direct-1',
      activeGroupId: null,
    }),
    null
  );

  // Even if activeGroupId were somehow set to a direct conversation ID, Groups rejects it
  assert.equal(
    resolveVisibleConversation({
      conversations,
      navTab: 'groups',
      activeInboxId: 'direct-1',
      activeGroupId: 'direct-1',
    }),
    null
  );

  // Selecting a valid group displays that group inside Groups
  assert.equal(
    resolveVisibleConversation({
      conversations,
      navTab: 'groups',
      activeInboxId: 'direct-1',
      activeGroupId: 'group-1',
    })?.id,
    'group-1'
  );

  // Non-chat tabs never return an active conversation
  assert.equal(
    resolveVisibleConversation({
      conversations,
      navTab: 'settings',
      activeInboxId: 'direct-1',
      activeGroupId: 'group-1',
    }),
    null
  );
  assert.equal(
    resolveVisibleConversation({
      conversations,
      navTab: 'contacts',
      activeInboxId: 'direct-1',
      activeGroupId: 'group-1',
    }),
    null
  );
});

test('reconcileActiveGroupId keeps valid groups and clears missing or non-group IDs', () => {
  const onlyDirect = [{ id: 'direct-1', type: 'direct' as const }];
  const mixed = [
    { id: 'direct-1', type: 'direct' as const },
    { id: 'group-1', type: 'group' as const },
  ];

  assert.equal(reconcileActiveGroupId(onlyDirect, 'direct-1'), null);
  assert.equal(reconcileActiveGroupId(onlyDirect, 'group-1'), null);
  assert.equal(reconcileActiveGroupId(mixed, 'group-1'), 'group-1');
  assert.equal(reconcileActiveGroupId(mixed, null), null);
});


