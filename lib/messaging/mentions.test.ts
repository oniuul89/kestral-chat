import test from 'node:test';
import assert from 'node:assert/strict';
import {
  doesMessageMentionUser,
  extractMentionedUsernames,
  filterMentionCandidates,
  findActiveMentionTrigger,
  insertMentionAtTrigger,
  parseMessageTextSegments,
} from './mentions';
import type { ConversationMemberItem } from '@/types/messaging';

const sampleMembers: ConversationMemberItem[] = [
  {
    userId: 'me',
    username: 'mozammel',
    displayName: 'Mozammel',
    avatarUrl: null,
    bio: '',
    role: 'owner',
    isOnline: true,
    lastSeenAt: null,
    lastReadAt: null,
  },
  {
    userId: 'u1',
    username: 'rahim_dev',
    displayName: 'Rahim Ahmed',
    avatarUrl: null,
    bio: '',
    role: 'member',
    isOnline: true,
    lastSeenAt: null,
    lastReadAt: null,
  },
  {
    userId: 'u2',
    username: 'sadia99',
    displayName: 'Sadia Islam',
    avatarUrl: null,
    bio: '',
    role: 'member',
    isOnline: false,
    lastSeenAt: null,
    lastReadAt: null,
  },
];

test('findActiveMentionTrigger detects @ triggers at start or after whitespace and ignores email addresses', () => {
  assert.deepEqual(findActiveMentionTrigger('@', 1), {
    startIndex: 0,
    endIndex: 1,
    query: '',
  });
  assert.deepEqual(findActiveMentionTrigger('Hey @rah', 8), {
    startIndex: 4,
    endIndex: 8,
    query: 'rah',
  });
  assert.equal(findActiveMentionTrigger('contact user@gmail.com', 18), null);
  assert.equal(findActiveMentionTrigger('Hello world', 11), null);
});

test('insertMentionAtTrigger inserts @username with trailing space and computes caret position', () => {
  const trigger = findActiveMentionTrigger('Hello @rah', 10)!;
  const inserted = insertMentionAtTrigger('Hello @rah', trigger, 'rahim_dev');
  assert.equal(inserted.nextText, 'Hello @rahim_dev ');
  assert.equal(inserted.nextCursorPos, 17);

  // Mid-sentence insertion without duplicating existing space
  const midTrigger = findActiveMentionTrigger('Hi @sa please check', 6)!;
  const midInserted = insertMentionAtTrigger('Hi @sa please check', midTrigger, 'sadia99');
  assert.equal(midInserted.nextText, 'Hi @sadia99 please check');
});

test('filterMentionCandidates excludes current user, prioritizes prefix/online matches, and includes @everyone', () => {
  const all = filterMentionCandidates(sampleMembers, 'me', '');
  assert.deepEqual(
    all.map((c) => c.username),
    ['rahim_dev', 'sadia99', 'everyone']
  );

  const querySad = filterMentionCandidates(sampleMembers, 'me', 'sad');
  assert.deepEqual(
    querySad.map((c) => c.username),
    ['sadia99']
  );

  const queryEvery = filterMentionCandidates(sampleMembers, 'me', 'eve');
  assert.deepEqual(
    queryEvery.map((c) => c.username),
    ['everyone']
  );
});

test('extractMentionedUsernames and doesMessageMentionUser match case-insensitively and ignore emails', () => {
  const handles = extractMentionedUsernames('Hi @Rahim_Dev & @sadia99, email me at test@rahim_dev.com');
  assert.deepEqual(handles, ['rahim_dev', 'sadia99']);

  assert.equal(doesMessageMentionUser('Hey @rahim_dev come online', 'rahim_dev'), true);
  assert.equal(doesMessageMentionUser('Hey @RAHIM_DEV!', 'rahim_dev'), true);
  assert.equal(doesMessageMentionUser('Meeting now @everyone', 'sadia99'), true);
  assert.equal(doesMessageMentionUser('Send to test@rahim_dev.com', 'rahim_dev'), false);
  assert.equal(doesMessageMentionUser('Hey @sadia99', 'rahim_dev'), false);
});

test('parseMessageTextSegments splits text and recognized mentions with self highlight flags', () => {
  const known = new Set(['rahim_dev', 'sadia99']);
  const segments = parseMessageTextSegments(
    'Hello @rahim_dev and @unknown_user and @everyone!',
    known,
    'rahim_dev'
  );

  assert.deepEqual(segments, [
    { type: 'text', value: 'Hello ' },
    { type: 'mention', value: '@rahim_dev', username: 'rahim_dev', isSelf: true, isEveryone: false },
    { type: 'text', value: ' and @unknown_user and ' },
    { type: 'mention', value: '@everyone', username: 'everyone', isSelf: true, isEveryone: true },
    { type: 'text', value: '!' },
  ]);
});
