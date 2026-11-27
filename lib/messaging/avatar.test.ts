import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AVATAR_DATA_URL_MAX,
  compactAvatarUrlForMessage,
  computeSquareCropRect,
  isSafeAvatarUrl,
  mergeGroupCandidates,
  validateAvatarFileInput,
} from './avatar';
import type { PublicProfile } from '@/types/messaging';

function makeUser(id: string, username: string, displayName: string): PublicProfile {
  return {
    id,
    username,
    displayName,
    avatarUrl: null,
    bio: '',
    lastSeenAt: null,
    isOnline: false,
  };
}

test('validateAvatarFileInput accepts standard raster images and blocks SVGs/oversized/empty files', () => {
  assert.equal(
    validateAvatarFileInput({ type: 'image/jpeg', name: 'selfie.jpg', size: 120_000 }),
    null
  );
  assert.equal(
    validateAvatarFileInput({ type: 'image/png', name: 'avatar.png', size: 500_000 }),
    null
  );
  assert.equal(
    validateAvatarFileInput({ type: '', name: 'photo.webp', size: 50_000 }),
    null
  );

  assert.match(
    validateAvatarFileInput({ type: 'image/svg+xml', name: 'evil.svg', size: 2048 }) ?? '',
    /not allowed/i
  );
  assert.match(
    validateAvatarFileInput({ type: 'image/jpeg', name: 'huge.jpg', size: 12 * 1024 * 1024 }) ?? '',
    /too large/i
  );
  assert.match(
    validateAvatarFileInput({ type: 'image/png', name: 'empty.png', size: 0 }) ?? '',
    /empty/i
  );
  assert.match(
    validateAvatarFileInput({ type: 'application/pdf', name: 'doc.pdf', size: 5000 }) ?? '',
    /JPG, PNG, WebP/i
  );
});

test('computeSquareCropRect centers crop on landscape, portrait, and square images', () => {
  assert.deepEqual(computeSquareCropRect(1200, 800), { sx: 200, sy: 0, size: 800 });
  assert.deepEqual(computeSquareCropRect(600, 1000), { sx: 0, sy: 200, size: 600 });
  assert.deepEqual(computeSquareCropRect(500, 500), { sx: 0, sy: 0, size: 500 });
});

test('isSafeAvatarUrl allows empty, https, legacy api path, and compact raster data URLs while blocking unsafe protocols', () => {
  assert.equal(isSafeAvatarUrl(''), true);
  assert.equal(isSafeAvatarUrl(null), true);
  assert.equal(isSafeAvatarUrl('https://lh3.googleusercontent.com/a/photo=s96-c'), true);
  assert.equal(isSafeAvatarUrl('/api/profile/avatar/avatar_1234.jpg'), true);
  assert.equal(isSafeAvatarUrl('data:image/jpeg;base64,/9j/4AAQSkZJRg=='), true);
  assert.equal(isSafeAvatarUrl('data:image/webp;base64,UklGRh4AAABXRUJQ'), true);

  assert.equal(isSafeAvatarUrl('javascript:alert(1)'), false);
  assert.equal(isSafeAvatarUrl('data:image/svg+xml;base64,PHN2Zz4='), false);
  assert.equal(isSafeAvatarUrl('data:text/html;base64,PGh0bWw+'), false);
  assert.equal(
    isSafeAvatarUrl(`data:image/jpeg;base64,${'A'.repeat(AVATAR_DATA_URL_MAX)}`),
    false
  );
});

test('compactAvatarUrlForMessage strips inline data URLs and oversized URLs to keep message docs lightweight', () => {
  assert.equal(
    compactAvatarUrlForMessage('https://lh3.googleusercontent.com/a/photo=s96-c'),
    'https://lh3.googleusercontent.com/a/photo=s96-c'
  );
  assert.equal(
    compactAvatarUrlForMessage('data:image/webp;base64,UklGRh4AAABXRUJQ'),
    ''
  );
  assert.equal(
    compactAvatarUrlForMessage(`https://example.com/${'a'.repeat(600)}`),
    ''
  );
  assert.equal(compactAvatarUrlForMessage(null), '');
});

test('mergeGroupCandidates merges contacts, recent peers, and directory users without duplicates and applies search filter', () => {
  const me = makeUser('u_me', 'myself', 'Me User');
  const alice = makeUser('u_alice', 'alice_dev', 'Alice Rahman');
  const bob = makeUser('u_bob', 'bob_k', 'Bob Karim');
  const charlie = makeUser('u_charlie', 'charlie_x', 'Charlie Hasan');

  const all = mergeGroupCandidates({
    currentUserId: me.id,
    contacts: [alice],
    recentPeers: [bob, alice, me],
    directoryUsers: [charlie, bob],
  });
  assert.deepEqual(
    all.map((u) => u.id),
    ['u_alice', 'u_bob', 'u_charlie']
  );

  const filtered = mergeGroupCandidates({
    currentUserId: me.id,
    contacts: [alice],
    recentPeers: [bob],
    directoryUsers: [charlie],
    excludeIds: new Set(['u_alice']),
    searchQuery: '@char',
  });
  assert.deepEqual(
    filtered.map((u) => u.id),
    ['u_charlie']
  );
});
