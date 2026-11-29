import test from 'node:test';
import assert from 'node:assert/strict';
import {
  encodeGroupNicknameDocId,
  normalizeGroupNickname,
  resolveMemberDisplayName,
  validateGroupNickname,
  type GroupNicknameMemberLike,
} from './group-nickname';

const SAMPLE_MEMBERS: GroupNicknameMemberLike[] = [
  {
    userId: 'u_me',
    displayName: 'Mozammel',
    profileDisplayName: 'Mozammel',
    groupNickname: null,
  },
  {
    userId: 'u_rahim',
    displayName: 'Captain Rahim',
    profileDisplayName: 'Rahim Uddin',
    groupNickname: 'Captain Rahim',
  },
  {
    userId: 'u_karim',
    displayName: 'Karim',
    profileDisplayName: 'Karim',
    groupNickname: null,
  },
];

test('normalizeGroupNickname trims and collapses whitespace cleanly', () => {
  assert.equal(normalizeGroupNickname('   Shadow   Fox  '), 'Shadow Fox');
  assert.equal(normalizeGroupNickname('   '), '');
});

test('encodeGroupNicknameDocId generates deterministic Firestore-safe IDs for ASCII and Unicode names', () => {
  const id1 = encodeGroupNicknameDocId('Shadow Fox');
  const id2 = encodeGroupNicknameDocId('  shadow   fox ');
  const idBangla = encodeGroupNicknameDocId('রাহুল বস');
  const idOther = encodeGroupNicknameDocId('Shadow Wolf');

  assert.equal(id1, id2);
  assert.notEqual(id1, idOther);
  assert.match(id1, /^[a-zA-Z0-9_-]{4,64}$/);
  assert.match(idBangla, /^[a-zA-Z0-9_-]{4,64}$/);
  assert.equal(encodeGroupNicknameDocId('   '), '');
});

test('validateGroupNickname rejects duplicates case-insensitively across group nicknames and active member names', () => {
  const dupCustom = validateGroupNickname('captain   rahim', SAMPLE_MEMBERS, 'u_me');
  assert.equal(dupCustom.valid, false);
  if (!dupCustom.valid) {
    assert.equal(dupCustom.isDuplicate, true);
  }

  const dupDefault = validateGroupNickname('KARIM', SAMPLE_MEMBERS, 'u_me');
  assert.equal(dupDefault.valid, false);
  if (!dupDefault.valid) {
    assert.equal(dupDefault.isDuplicate, true);
  }

  // Own current name is allowed (not a conflict with self)
  const ownName = validateGroupNickname('Mozammel', SAMPLE_MEMBERS, 'u_me');
  assert.equal(ownName.valid, true);

  // Unique new group name succeeds
  const unique = validateGroupNickname('Night Owl', SAMPLE_MEMBERS, 'u_me');
  assert.equal(unique.valid, true);
  if (unique.valid && !unique.isClear) {
    assert.equal(unique.normalized, 'Night Owl');
    assert.equal(unique.key, 'night owl');
    assert.match(unique.docId, /^[a-zA-Z0-9_-]+$/);
  }
});

test('validateGroupNickname supports clearing to profile default and rejects too-short, too-long, or reserved names', () => {
  const cleared = validateGroupNickname('   ', SAMPLE_MEMBERS, 'u_me');
  assert.equal(cleared.valid, true);
  if (cleared.valid) {
    assert.equal(cleared.isClear, true);
  }

  const tooShort = validateGroupNickname('A', SAMPLE_MEMBERS, 'u_me');
  assert.equal(tooShort.valid, false);

  const tooLong = validateGroupNickname('x'.repeat(41), SAMPLE_MEMBERS, 'u_me');
  assert.equal(tooLong.valid, false);

  const reserved = validateGroupNickname('Everyone', SAMPLE_MEMBERS, 'u_me');
  assert.equal(reserved.valid, false);
});

test('resolveMemberDisplayName uses groupNickname only inside groups and keeps direct chats isolated to profile name', () => {
  const member = {
    displayName: 'Mozammel',
    profileDisplayName: 'Mozammel Haque',
    groupNickname: 'Group Boss',
  };

  assert.equal(resolveMemberDisplayName(member, 'group'), 'Group Boss');
  assert.equal(resolveMemberDisplayName(member, 'direct'), 'Mozammel Haque');

  const noNickname = {
    displayName: 'Mozammel Haque',
    profileDisplayName: 'Mozammel Haque',
    groupNickname: null,
  };
  assert.equal(resolveMemberDisplayName(noNickname, 'group'), 'Mozammel Haque');
});
