import type { ConversationMemberItem } from '@/types/messaging';

export interface ActiveMentionTrigger {
  startIndex: number;
  endIndex: number;
  query: string;
}

export interface MentionCandidate {
  id: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  isOnline: boolean;
  isEveryone?: boolean;
}

export type MessageTextSegment =
  | { type: 'text'; value: string }
  | {
      type: 'mention';
      value: string;
      username: string;
      isSelf: boolean;
      isEveryone: boolean;
    };

const MENTION_TOKEN_REGEX = /(^|[\s([{"'])@([a-zA-Z0-9_]{2,24})\b/g;

/**
 * Detects an active `@query` mention trigger at `cursorPos`.
 * Requires `@` to be at the start of text or preceded by whitespace / opening
 * punctuation so email addresses (e.g. name@gmail.com) never trigger mentions.
 */
export function findActiveMentionTrigger(
  text: string,
  cursorPos: number
): ActiveMentionTrigger | null {
  const safeCursor = Math.max(0, Math.min(cursorPos, text.length));
  const beforeCursor = text.slice(0, safeCursor);
  const match = beforeCursor.match(/(?:^|[\s([{"'])@([a-zA-Z0-9_]{0,24})$/);
  if (!match) return null;

  const query = match[1] ?? '';
  const atIndex = safeCursor - query.length - 1;
  if (atIndex < 0 || text[atIndex] !== '@') return null;

  return {
    startIndex: atIndex,
    endIndex: safeCursor,
    query,
  };
}

/**
 * Replaces the active `@query` span with `@username ` and returns the updated
 * text plus next caret index.
 */
export function insertMentionAtTrigger(
  text: string,
  trigger: Pick<ActiveMentionTrigger, 'startIndex' | 'endIndex'>,
  username: string
): { nextText: string; nextCursorPos: number } {
  const cleanHandle = username.trim().replace(/^@+/, '').toLowerCase();
  const prefix = text.slice(0, trigger.startIndex);
  const suffix = text.slice(trigger.endIndex);
  const needsTrailingSpace = suffix.length === 0 || !/^\s/.test(suffix);
  const insertion = `@${cleanHandle}${needsTrailingSpace ? ' ' : ''}`;
  const nextText = `${prefix}${insertion}${suffix}`;
  return {
    nextText,
    nextCursorPos: prefix.length + insertion.length,
  };
}

/**
 * Filters and ranks group members (plus `@everyone`) for the composer autocomplete menu.
 */
export function filterMentionCandidates(
  members: ConversationMemberItem[],
  currentUserId: string,
  query: string
): MentionCandidate[] {
  const q = query.trim().toLowerCase();
  const seen = new Set<string>();
  const matchedMembers: MentionCandidate[] = [];

  for (const m of members) {
    if (!m.userId || m.userId === currentUserId) continue;
    const uname = (m.username || '').trim().toLowerCase();
    if (!uname || seen.has(uname)) continue;
    seen.add(uname);

    const dname = (m.displayName || '').trim().toLowerCase();
    if (!q || uname.includes(q) || dname.includes(q)) {
      matchedMembers.push({
        id: m.userId,
        username: uname,
        displayName: m.displayName || uname,
        avatarUrl: m.avatarUrl ?? null,
        isOnline: Boolean(m.isOnline),
      });
    }
  }

  matchedMembers.sort((a, b) => {
    const aPrefix = q && a.username.startsWith(q) ? 0 : 1;
    const bPrefix = q && b.username.startsWith(q) ? 0 : 1;
    if (aPrefix !== bPrefix) return aPrefix - bPrefix;
    if (a.isOnline !== b.isOnline) return a.isOnline ? -1 : 1;
    return a.displayName.localeCompare(b.displayName);
  });

  const result = matchedMembers.slice(0, 8);
  const otherMemberCount = members.filter((m) => m.userId && m.userId !== currentUserId).length;
  if (
    otherMemberCount >= 2 &&
    (!q || 'everyone'.startsWith(q) || 'all'.startsWith(q))
  ) {
    result.push({
      id: '__everyone__',
      username: 'everyone',
      displayName: 'Everyone in group',
      avatarUrl: null,
      isOnline: true,
      isEveryone: true,
    });
  }

  return result;
}

/**
 * Extracts unique lowercased mentioned handles from a message body.
 * Skips email addresses because `@` must follow start-of-string or whitespace/punctuation.
 */
export function extractMentionedUsernames(text: string | null | undefined): string[] {
  if (!text) return [];
  const found = new Set<string>();
  MENTION_TOKEN_REGEX.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = MENTION_TOKEN_REGEX.exec(text)) !== null) {
    const handle = (match[2] ?? '').toLowerCase();
    if (handle) found.add(handle);
  }
  return Array.from(found);
}

/**
 * Checks whether a message body tags the given user (`@username`) or `@everyone`.
 */
export function doesMessageMentionUser(
  text: string | null | undefined,
  currentUsername: string | null | undefined
): boolean {
  const me = (currentUsername ?? '').trim().toLowerCase();
  if (!text || !me) return false;
  const handles = extractMentionedUsernames(text);
  return handles.includes(me) || handles.includes('everyone');
}

/**
 * Splits a message body into plain text and highlighted mention segments
 * for safe React rendering without raw HTML injection.
 */
export function parseMessageTextSegments(
  text: string,
  knownUsernames?: ReadonlySet<string>,
  currentUsername?: string | null
): MessageTextSegment[] {
  if (!text) return [];
  const me = (currentUsername ?? '').trim().toLowerCase();
  const segments: MessageTextSegment[] = [];
  MENTION_TOKEN_REGEX.lastIndex = 0;

  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = MENTION_TOKEN_REGEX.exec(text)) !== null) {
    const leading = match[1] ?? '';
    const rawHandle = match[2] ?? '';
    const lowerHandle = rawHandle.toLowerCase();
    const mentionStart = match.index + leading.length;
    const mentionEnd = mentionStart + 1 + rawHandle.length;

    const isEveryone = lowerHandle === 'everyone';
    const isSelf = Boolean(me) && (lowerHandle === me || isEveryone);
    const isRecognized =
      isEveryone ||
      isSelf ||
      !knownUsernames ||
      knownUsernames.size === 0 ||
      knownUsernames.has(lowerHandle);

    if (!isRecognized) {
      continue;
    }

    if (mentionStart > lastIndex) {
      segments.push({ type: 'text', value: text.slice(lastIndex, mentionStart) });
    }

    segments.push({
      type: 'mention',
      value: `@${rawHandle}`,
      username: lowerHandle,
      isSelf,
      isEveryone,
    });
    lastIndex = mentionEnd;
  }

  if (lastIndex < text.length) {
    segments.push({ type: 'text', value: text.slice(lastIndex) });
  }

  return segments.length > 0 ? segments : [{ type: 'text', value: text }];
}
