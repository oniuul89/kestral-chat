import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ACCOUNT_DELETED_STORAGE_KEY,
  AccountDeletedError,
  buildDeletedUserRecordPayload,
  clearAccountDeletedNotice,
  DEFAULT_ACCOUNT_DELETED_MESSAGE,
  DELETED_REASON_MAX_LENGTH,
  isAccountDeletedError,
  readAccountDeletedNotice,
  sanitizeDeletionReason,
  shouldEnforceDeletionWatch,
  writeAccountDeletedNotice,
  type StorageLike,
} from './account-deletion';

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
  };
}

test('AccountDeletedError and isAccountDeletedError identify admin-deleted errors reliably', () => {
  const err = new AccountDeletedError('Policy violation');
  assert.equal(isAccountDeletedError(err), true);
  assert.equal(err.reason, 'Policy violation');
  assert.equal(err.message, DEFAULT_ACCOUNT_DELETED_MESSAGE);
  assert.equal(isAccountDeletedError({ code: 'auth/account-deleted-by-admin' }), true);
  assert.equal(isAccountDeletedError(new Error('Other error')), false);
  assert.equal(isAccountDeletedError(null), false);
});

test('buildDeletedUserRecordPayload enforces non-self deletion and clamps reason length', () => {
  const longReason = 'x'.repeat(DELETED_REASON_MAX_LENGTH + 80);
  const payload = buildDeletedUserRecordPayload({
    targetUid: 'user_123',
    actingAdminUid: 'admin_999',
    reason: longReason,
  });
  assert.equal(payload.uid, 'user_123');
  assert.equal(payload.deletedBy, 'admin_999');
  assert.equal(payload.reason.length, DELETED_REASON_MAX_LENGTH);

  assert.throws(
    () =>
      buildDeletedUserRecordPayload({
        targetUid: 'admin_999',
        actingAdminUid: 'admin_999',
      }),
    /Cannot remove the active administrator account/
  );
  assert.equal(sanitizeDeletionReason('   '), 'Account deleted by administrator');
});

test('shouldEnforceDeletionWatch watches regular signed-in users and skips admins or guests', () => {
  assert.equal(shouldEnforceDeletionWatch({ uid: 'user_123', isAdmin: false }), true);
  assert.equal(shouldEnforceDeletionWatch({ uid: 'admin_1', isAdmin: true }), false);
  assert.equal(shouldEnforceDeletionWatch({ uid: '', isAdmin: false }), false);
  assert.equal(shouldEnforceDeletionWatch({ uid: null, isAdmin: false }), false);
});

test('session notice helpers persist, read, and clear the forced-logout notice cleanly', () => {
  const storage = createMemoryStorage();
  assert.equal(readAccountDeletedNotice(storage), null);

  const written = writeAccountDeletedNotice(storage);
  assert.equal(written, DEFAULT_ACCOUNT_DELETED_MESSAGE);
  assert.equal(readAccountDeletedNotice(storage), DEFAULT_ACCOUNT_DELETED_MESSAGE);
  assert.equal(storage.getItem(ACCOUNT_DELETED_STORAGE_KEY), DEFAULT_ACCOUNT_DELETED_MESSAGE);

  clearAccountDeletedNotice(storage);
  assert.equal(readAccountDeletedNotice(storage), null);
});
