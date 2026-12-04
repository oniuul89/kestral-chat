import test from 'node:test';
import assert from 'node:assert/strict';
import {
  doesDirectConversationInvolveUser,
  extractDirectParticipantUids,
  isDirectConversationOrphaned,
  selectNextGroupLastMessage,
  shouldHideDirectConversationForMissingPeer,
} from './user-purge';

test('extractDirectParticipantUids parses directPairKey, dm IDs, and member lists reliably', () => {
  assert.deepEqual(
    extractDirectParticipantUids({
      conversationId: 'dm_u1_u2',
      directPairKey: 'u1:u2',
      memberUids: ['u1'],
    }),
    ['u1', 'u2']
  );

  assert.deepEqual(
    extractDirectParticipantUids({
      conversationId: 'dm_alpha_beta',
      directPairKey: '',
      memberUids: [],
    }),
    ['alpha', 'beta']
  );
});

test('doesDirectConversationInvolveUser detects target user even if member doc was already removed', () => {
  assert.equal(
    doesDirectConversationInvolveUser(
      {
        conversationId: 'dm_abc123_xyz789',
        directPairKey: 'abc123:xyz789',
        memberUids: ['abc123'],
      },
      'xyz789'
    ),
    true
  );

  assert.equal(
    doesDirectConversationInvolveUser(
      {
        conversationId: 'dm_abc123_xyz789',
        directPairKey: 'abc123:xyz789',
        memberUids: ['abc123'],
      },
      'other999'
    ),
    false
  );
});

test('isDirectConversationOrphaned flags any DM where either participant is no longer an active user', () => {
  const activeUids = new Set(['u1', 'u2']);

  assert.equal(
    isDirectConversationOrphaned(
      { conversationId: 'dm_u1_u2', directPairKey: 'u1:u2', memberUids: ['u1', 'u2'] },
      activeUids
    ),
    false
  );

  assert.equal(
    isDirectConversationOrphaned(
      { conversationId: 'dm_u1_deletedUser', directPairKey: 'u1:deletedUser', memberUids: ['u1'] },
      activeUids
    ),
    true
  );

  assert.equal(
    isDirectConversationOrphaned(
      { conversationId: 'dm_onlyone', directPairKey: '', memberUids: ['u1'] },
      activeUids
    ),
    true
  );
});

test('selectNextGroupLastMessage chooses the newest remaining message or resets cleanly to empty', () => {
  const empty = selectNextGroupLastMessage([]);
  assert.equal(empty.lastMessageId, '');
  assert.equal(empty.lastMessagePreview, '');
  assert.equal(empty.lastMessageSenderId, '');
  assert.equal(empty.lastMessageSenderName, '');
  assert.equal(empty.lastMessageType, 'text');

  const chosen = selectNextGroupLastMessage([
    {
      id: 'm1',
      senderId: 'u1',
      senderName: 'Alice',
      body: 'Earlier message',
      messageType: 'text',
      createdAtMs: 1000,
      createdAtRaw: 'ts1',
    },
    {
      id: 'm2',
      senderId: 'u2',
      senderName: 'Bob',
      body: '',
      messageType: 'audio',
      createdAtMs: 5000,
      createdAtRaw: 'ts2',
    },
  ]);

  assert.equal(chosen.lastMessageId, 'm2');
  assert.equal(chosen.lastMessagePreview, 'Voice message');
  assert.equal(chosen.lastMessageSenderId, 'u2');
  assert.equal(chosen.lastMessageSenderName, 'Bob');
  assert.equal(chosen.lastMessageType, 'audio');
  assert.equal(chosen.lastMessageAt, 'ts2');
});

test('shouldHideDirectConversationForMissingPeer hides DMs for missing peers while preserving groups', () => {
  const missing = new Set(['deleted_uid']);
  assert.equal(
    shouldHideDirectConversationForMissingPeer({
      type: 'direct',
      peerUserId: 'deleted_uid',
      missingPeerIds: missing,
    }),
    true
  );
  assert.equal(
    shouldHideDirectConversationForMissingPeer({
      type: 'direct',
      peerUserId: 'active_uid',
      missingPeerIds: missing,
    }),
    false
  );
  assert.equal(
    shouldHideDirectConversationForMissingPeer({
      type: 'group',
      peerUserId: 'deleted_uid',
      missingPeerIds: missing,
    }),
    false
  );
});
