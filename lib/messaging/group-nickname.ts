export const GROUP_NICKNAME_MIN = 2;
export const GROUP_NICKNAME_MAX = 40;

const RESERVED_GROUP_NICKNAMES = new Set(['everyone', 'all', 'here']);

export interface GroupNicknameMemberLike {
  userId: string;
  displayName: string;
  groupNickname?: string | null;
  profileDisplayName?: string;
}

export type GroupNicknameValidationResult =
  | {
      valid: true;
      isClear: true;
      normalized: '';
      key: '';
      docId: '';
    }
  | {
      valid: true;
      isClear: false;
      normalized: string;
      key: string;
      docId: string;
    }
  | {
      valid: false;
      isDuplicate?: boolean;
      error: string;
    };

/**
 * Trims and collapses internal whitespace so visually identical group names normalize cleanly.
 */
export function normalizeGroupNickname(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ');
}

/**
 * Case-insensitive comparison key for uniqueness checks within a group.
 */
export function normalizeGroupNicknameKey(raw: string): string {
  return normalizeGroupNickname(raw).toLowerCase();
}

/**
 * Deterministically encodes any Unicode/ASCII normalized nickname into a Firestore-safe
 * document ID matching `^[a-zA-Z0-9_\-]+$` (<= 64 chars) for atomic uniqueness claims.
 */
export function encodeGroupNicknameDocId(raw: string): string {
  const key = normalizeGroupNicknameKey(raw);
  if (!key) return '';

  // Dual 32-bit FNV-1a / Murmur-mix hashes over UTF-8 code points for collision resistance
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < key.length; i++) {
    const code = key.charCodeAt(i);
    h1 ^= code;
    h1 = Math.imul(h1, 0x01000193) >>> 0;

    h2 ^= code + i * 31;
    h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
    h2 ^= h2 >>> 13;
  }

  const asciiSlug = key
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 20);
  const hex1 = h1.toString(16).padStart(8, '0');
  const hex2 = h2.toString(16).padStart(8, '0');

  return asciiSlug ? `nk_${asciiSlug}_${hex1}_${hex2}` : `nk_${hex1}_${hex2}_${key.length}`;
}

/**
 * Validates a user's proposed per-group nickname for length, reserved keywords,
 * and case-insensitive uniqueness against all other members in the same group.
 */
export function validateGroupNickname(
  raw: string,
  members: GroupNicknameMemberLike[],
  currentUserId: string
): GroupNicknameValidationResult {
  const normalized = normalizeGroupNickname(raw);
  if (!normalized) {
    return {
      valid: true,
      isClear: true,
      normalized: '',
      key: '',
      docId: '',
    };
  }

  if (normalized.length < GROUP_NICKNAME_MIN) {
    return {
      valid: false,
      error: `Name must be at least ${GROUP_NICKNAME_MIN} characters.`,
    };
  }

  if (normalized.length > GROUP_NICKNAME_MAX) {
    return {
      valid: false,
      error: `Name must be ${GROUP_NICKNAME_MAX} characters or fewer.`,
    };
  }

  const key = normalized.toLowerCase();
  if (RESERVED_GROUP_NICKNAMES.has(key)) {
    return {
      valid: false,
      error: 'That name is reserved for group mentions. Please pick another name.',
    };
  }

  for (const member of members) {
    if (!member.userId || member.userId === currentUserId) continue;

    const existingCustomKey = member.groupNickname
      ? normalizeGroupNicknameKey(member.groupNickname)
      : '';
    const existingEffectiveKey = normalizeGroupNicknameKey(member.displayName || '');
    const existingProfileKey = member.profileDisplayName
      ? normalizeGroupNicknameKey(member.profileDisplayName)
      : '';

    if (
      (existingCustomKey && existingCustomKey === key) ||
      (existingEffectiveKey && existingEffectiveKey === key) ||
      (!existingCustomKey && existingProfileKey && existingProfileKey === key)
    ) {
      return {
        valid: false,
        isDuplicate: true,
        error: 'This name is already used by another member in this group. Choose a unique name.',
      };
    }
  }

  return {
    valid: true,
    isClear: false,
    normalized,
    key,
    docId: encodeGroupNicknameDocId(key),
  };
}

/**
 * Resolves the effective display name for a conversation member while guaranteeing
 * group nicknames never leak into direct messages or user profiles.
 */
export function resolveMemberDisplayName(
  member: {
    groupNickname?: string | null;
    profileDisplayName?: string | null;
    displayName: string;
  },
  conversationType: 'direct' | 'group'
): string {
  const profileName = (member.profileDisplayName || member.displayName || 'User').trim() || 'User';
  if (conversationType !== 'group') {
    return profileName;
  }
  const custom = (member.groupNickname ?? '').trim();
  return custom || profileName;
}
