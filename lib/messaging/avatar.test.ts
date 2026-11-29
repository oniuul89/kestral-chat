import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AVATAR_DATA_URL_MAX,
  AVATAR_MAX_ZOOM,
  AVATAR_MIN_ZOOM,
  clampAvatarCropTransform,
  clampAvatarZoom,
  compactAvatarUrlForMessage,
  computeCoverScale,
  computeSquareCropRect,
  getEffectiveImageDimensions,
  isSafeAvatarUrl,
  mergeGroupCandidates,
  nextAvatarRotation,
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

test('avatar crop geometry computes cover scale, quarter-turn rotations, and clamps pan offsets cleanly', () => {
  assert.deepEqual(getEffectiveImageDimensions(1200, 800, 0), { width: 1200, height: 800 });
  assert.deepEqual(getEffectiveImageDimensions(1200, 800, 90), { width: 800, height: 1200 });
  assert.deepEqual(getEffectiveImageDimensions(1200, 800, 180), { width: 1200, height: 800 });
  assert.deepEqual(getEffectiveImageDimensions(1200, 800, 270), { width: 800, height: 1200 });

  assert.equal(nextAvatarRotation(0), 90);
  assert.equal(nextAvatarRotation(90), 180);
  assert.equal(nextAvatarRotation(180), 270);
  assert.equal(nextAvatarRotation(270), 0);

  assert.equal(clampAvatarZoom(0.2), AVATAR_MIN_ZOOM);
  assert.equal(clampAvatarZoom(9.5), AVATAR_MAX_ZOOM);
  assert.equal(clampAvatarZoom(1.75), 1.75);

  // Landscape 1200x600 in 260px viewport: cover scale = 260/600, renderedW = 520, renderedH = 260
  // At zoom=1: maxOffsetX = (520 - 260) / 2 = 130, maxOffsetY = 0
  const baseScale = computeCoverScale(1200, 600, 260);
  assert.ok(Math.abs(baseScale - 260 / 600) < 1e-9);

  const clampedLandscape = clampAvatarCropTransform({
    naturalWidth: 1200,
    naturalHeight: 600,
    viewportSize: 260,
    transform: { zoom: 1, offsetX: 500, offsetY: 120, rotation: 0 },
  });
  assert.ok(Math.abs(clampedLandscape.offsetX - 130) < 1e-6);
  assert.equal(clampedLandscape.offsetY, 0);

  // When rotated 90 deg, portrait 600x1200 allows vertical pan up to 130px and 0 horizontal pan at zoom=1
  const clampedRotated = clampAvatarCropTransform({
    naturalWidth: 1200,
    naturalHeight: 600,
    viewportSize: 260,
    transform: { zoom: 1, offsetX: 80, offsetY: -400, rotation: 90 },
  });
  assert.equal(clampedRotated.offsetX, 0);
  assert.ok(Math.abs(clampedRotated.offsetY - -130) < 1e-6);

  // At zoom=2 on square 500x500 in 260px viewport: rendered = 520x520, maxOffset = 130 both axes
  const clampedZoomed = clampAvatarCropTransform({
    naturalWidth: 500,
    naturalHeight: 500,
    viewportSize: 260,
    transform: { zoom: 2, offsetX: -200, offsetY: 95, rotation: 0 },
  });
  assert.ok(Math.abs(clampedZoomed.offsetX - -130) < 1e-6);
  assert.equal(clampedZoomed.offsetY, 95);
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
