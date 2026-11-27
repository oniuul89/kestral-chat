import test from 'node:test';
import assert from 'node:assert/strict';
import { buildMessageTimeline, formatDuration, formatFileSize } from './formatters';
import type { MessageItem } from '@/types/messaging';

function makeMsg(overrides: Partial<MessageItem>): MessageItem {
  return {
    id: 'm1',
    conversationId: 'c1',
    senderId: 'u1',
    senderName: 'Alex',
    senderUsername: 'alex',
    senderAvatarUrl: null,
    clientMessageId: 'cm1',
    messageType: 'text',
    body: 'Hello',
    replyToId: null,
    replyTo: null,
    forwardedFromId: null,
    attachments: [],
    reactions: [],
    receipts: [],
    status: 'sent',
    createdAt: '2026-11-25T10:00:00.000Z',
    editedAt: null,
    deletedAt: null,
    ...overrides,
  };
}

test('buildMessageTimeline groups consecutive messages within 5 minutes and inserts date & unread markers', () => {
  const messages: MessageItem[] = [
    makeMsg({ id: 'm1', senderId: 'u1', createdAt: '2026-11-25T10:00:00.000Z' }),
    makeMsg({ id: 'm2', senderId: 'u1', createdAt: '2026-11-25T10:02:00.000Z' }),
    makeMsg({ id: 'm3', senderId: 'u2', senderName: 'Maya', createdAt: '2026-11-25T10:03:00.000Z' }),
  ];

  const timeline = buildMessageTimeline(messages, {
    currentUserId: 'u1',
    isGroup: true,
    lastReadAt: '2026-11-25T10:02:30.000Z',
    now: new Date('2026-11-25T12:00:00.000Z'),
  });

  assert.equal(timeline[0]?.kind, 'date');
  assert.equal(timeline[1]?.kind, 'message');
  if (timeline[1]?.kind === 'message') {
    assert.equal(timeline[1].isFirstInGroup, true);
    assert.equal(timeline[1].isLastInGroup, false);
  }
  assert.equal(timeline[2]?.kind, 'message');
  if (timeline[2]?.kind === 'message') {
    assert.equal(timeline[2].isFirstInGroup, false);
    assert.equal(timeline[2].isLastInGroup, true);
  }
  assert.equal(timeline[3]?.kind, 'unread');
  assert.equal(timeline[4]?.kind, 'message');
  if (timeline[4]?.kind === 'message') {
    assert.equal(timeline[4].showSenderName, true);
  }
});

test('formatFileSize and formatDuration format accurately', () => {
  assert.equal(formatFileSize(512), '512 B');
  assert.equal(formatFileSize(2048), '2.0 KB');
  assert.equal(formatFileSize(2 * 1024 * 1024), '2.0 MB');
  assert.equal(formatDuration(65000), '1:05');
  assert.equal(formatDuration(0), '0:00');
});
