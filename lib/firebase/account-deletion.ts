export const ACCOUNT_DELETED_STORAGE_KEY = 'kestrel_account_deleted_notice';
export const DELETED_REASON_MAX_LENGTH = 200;

export const DEFAULT_ACCOUNT_DELETED_MESSAGE =
  'Your account was deleted by an administrator and can no longer access Kestrel. Create a new account to continue using the app.';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export class AccountDeletedError extends Error {
  readonly code = 'auth/account-deleted-by-admin' as const;
  readonly reason: string;

  constructor(reason?: string) {
    const cleanReason = sanitizeDeletionReason(reason);
    super(DEFAULT_ACCOUNT_DELETED_MESSAGE);
    this.name = 'AccountDeletedError';
    this.reason = cleanReason;
  }
}

export function isAccountDeletedError(err: unknown): err is AccountDeletedError {
  if (err instanceof AccountDeletedError) return true;
  if (err && typeof err === 'object' && 'code' in err) {
    return (err as { code?: unknown }).code === 'auth/account-deleted-by-admin';
  }
  return false;
}

export function sanitizeDeletionReason(raw?: string | null): string {
  const cleaned = (raw ?? '').trim().slice(0, DELETED_REASON_MAX_LENGTH);
  return cleaned || 'Account deleted by administrator';
}

export function buildDeletedUserRecordPayload(params: {
  targetUid: string;
  actingAdminUid: string;
  reason?: string;
}): {
  uid: string;
  deletedBy: string;
  reason: string;
} {
  const uid = params.targetUid.trim().slice(0, 128);
  const deletedBy = params.actingAdminUid.trim().slice(0, 128);
  if (!uid || !deletedBy) {
    throw new Error('Target user ID and administrator ID are required.');
  }
  if (uid === deletedBy) {
    throw new Error('Cannot remove the active administrator account.');
  }
  return {
    uid,
    deletedBy,
    reason: sanitizeDeletionReason(params.reason),
  };
}

export function shouldEnforceDeletionWatch(params: {
  uid: string | null | undefined;
  isAdmin: boolean;
}): boolean {
  if (!params.uid || !params.uid.trim()) return false;
  if (params.isAdmin) return false;
  return true;
}

export function readAccountDeletedNotice(storage: StorageLike | null | undefined): string | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(ACCOUNT_DELETED_STORAGE_KEY);
    if (!raw) return null;
    const trimmed = raw.trim();
    return trimmed ? trimmed.slice(0, 400) : null;
  } catch {
    return null;
  }
}

export function writeAccountDeletedNotice(
  storage: StorageLike | null | undefined,
  message: string = DEFAULT_ACCOUNT_DELETED_MESSAGE
): string {
  const clean = message.trim().slice(0, 400) || DEFAULT_ACCOUNT_DELETED_MESSAGE;
  if (!storage) return clean;
  try {
    storage.setItem(ACCOUNT_DELETED_STORAGE_KEY, clean);
  } catch {
    // Ignore storage quota or private-mode restrictions
  }
  return clean;
}

export function clearAccountDeletedNotice(storage: StorageLike | null | undefined): void {
  if (!storage) return;
  try {
    storage.removeItem(ACCOUNT_DELETED_STORAGE_KEY);
  } catch {
    // Ignore storage restrictions
  }
}
