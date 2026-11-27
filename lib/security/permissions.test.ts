import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canChangeMemberRole,
  canDeleteMessage,
  canEditMessage,
  canManageGroupMembers,
  canRemoveMember,
} from './permissions';

test('group member management permissions enforce owner/admin boundaries', () => {
  assert.equal(canManageGroupMembers('owner'), true);
  assert.equal(canManageGroupMembers('admin'), true);
  assert.equal(canManageGroupMembers('member'), false);

  assert.equal(canRemoveMember('u1', 'member', 'u1', 'member'), true); // self leave
  assert.equal(canRemoveMember('u1', 'member', 'u2', 'member'), false);
  assert.equal(canRemoveMember('u1', 'admin', 'u2', 'owner'), false);
  assert.equal(canRemoveMember('u1', 'admin', 'u2', 'admin'), false);
  assert.equal(canRemoveMember('u1', 'owner', 'u2', 'admin'), true);

  assert.equal(canChangeMemberRole('admin', 'member', 'admin'), false);
  assert.equal(canChangeMemberRole('owner', 'member', 'admin'), true);
  assert.equal(canChangeMemberRole('owner', 'owner', 'member'), false);
});

test('message edit and delete permissions restrict to non-deleted author', () => {
  assert.equal(canEditMessage('u1', 'u1', null), true);
  assert.equal(canEditMessage('u2', 'u1', null), false);
  assert.equal(canEditMessage('u1', 'u1', '2026-11-25T10:00:00Z'), false);
  assert.equal(canDeleteMessage('u1', 'u1', null), true);
  assert.equal(canDeleteMessage('u2', 'u1', null), false);
});
