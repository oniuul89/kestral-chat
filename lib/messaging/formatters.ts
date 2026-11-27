import type { MessageItem } from '@/types/messaging';

export type TimelineEntry =
  | { kind: 'date'; id: string; label: string }
  | { kind: 'unread'; id: string; count: number }
  | {
      kind: 'message';
      id: string;
      message: MessageItem;
      isFirstInGroup: boolean;
      isLastInGroup: boolean;
      showSenderName: boolean;
    };

const GROUP_WINDOW_MS = 5 * 60 * 1000;

export function formatDayLabel(isoDate: string, now: Date = new Date()): string {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return '';

  const startOfDate = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const startOfNow = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const diffDays = Math.round(
    (startOfNow.getTime() - startOfDate.getTime()) / (1000 * 60 * 60 * 24)
  );

  if (diffDays === 0) return 'Today';
  if (diffDays === 1) return 'Yesterday';
  if (diffDays < 7 && diffDays > 1) {
    return date.toLocaleDateString('en-US', { weekday: 'long' });
  }
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: date.getFullYear() === now.getFullYear() ? undefined : 'numeric',
  });
}

export function formatMessageTime(isoDate: string): string {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function formatSidebarTime(isoDate: string, now: Date = new Date()): string {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return '';
  const startOfDate = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const startOfNow = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const diffDays = Math.round(
    (startOfNow.getTime() - startOfDate.getTime()) / (1000 * 60 * 60 * 24)
  );
  if (diffDays === 0) {
    return date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  }
  if (diffDays === 1) return 'Yesterday';
  if (diffDays < 7 && diffDays > 1) {
    return date.toLocaleDateString('en-US', { weekday: 'short' });
  }
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatDuration(ms: number | null | undefined): string {
  if (!ms || ms <= 0) return '0:00';
  const totalSeconds = Math.floor(ms / 1000);
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export function formatLastSeen(isoDate: string | null, now: Date = new Date()): string {
  if (!isoDate) return 'Offline';
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return 'Offline';
  const diffMs = now.getTime() - date.getTime();
  const diffMins = Math.floor(diffMs / 60000);
  if (diffMins < 1) return 'Last seen just now';
  if (diffMins < 60) return `Last seen ${diffMins}m ago`;
  const diffHours = Math.floor(diffMins / 60);
  if (diffHours < 24) return `Last seen ${diffHours}h ago`;
  return `Last seen ${formatDayLabel(isoDate, now)}`;
}

export function buildMessageTimeline(
  messages: MessageItem[],
  options: {
    currentUserId: string;
    isGroup: boolean;
    lastReadAt: string | null;
    now?: Date;
  }
): TimelineEntry[] {
  const entries: TimelineEntry[] = [];
  const now = options.now ?? new Date();
  let lastDayKey = '';
  let unreadInserted = false;

  const lastReadMs = options.lastReadAt ? new Date(options.lastReadAt).getTime() : 0;
  const unreadMessagesCount = options.lastReadAt
    ? messages.filter(
        (m) =>
          m.senderId !== options.currentUserId &&
          new Date(m.createdAt).getTime() > lastReadMs
      ).length
    : 0;

  for (let i = 0; i < messages.length; i += 1) {
    const msg = messages[i];
    const prev = i > 0 ? messages[i - 1] : null;
    const next = i < messages.length - 1 ? messages[i + 1] : null;

    const d = new Date(msg.createdAt);
    const dayKey = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
    if (dayKey !== lastDayKey) {
      entries.push({
        kind: 'date',
        id: `date-${dayKey}`,
        label: formatDayLabel(msg.createdAt, now),
      });
      lastDayKey = dayKey;
    }

    if (
      !unreadInserted &&
      unreadMessagesCount > 0 &&
      msg.senderId !== options.currentUserId &&
      new Date(msg.createdAt).getTime() > lastReadMs
    ) {
      entries.push({
        kind: 'unread',
        id: `unread-${msg.id}`,
        count: unreadMessagesCount,
      });
      unreadInserted = true;
    }

    const sameSenderAsPrev =
      !!prev &&
      prev.messageType !== 'system' &&
      msg.messageType !== 'system' &&
      prev.senderId === msg.senderId &&
      new Date(msg.createdAt).getTime() - new Date(prev.createdAt).getTime() <= GROUP_WINDOW_MS &&
      new Date(prev.createdAt).toDateString() === d.toDateString();

    const sameSenderAsNext =
      !!next &&
      next.messageType !== 'system' &&
      msg.messageType !== 'system' &&
      next.senderId === msg.senderId &&
      new Date(next.createdAt).getTime() - new Date(msg.createdAt).getTime() <= GROUP_WINDOW_MS &&
      new Date(next.createdAt).toDateString() === d.toDateString();

    const isFirstInGroup = !sameSenderAsPrev;
    const isLastInGroup = !sameSenderAsNext;

    entries.push({
      kind: 'message',
      id: msg.id,
      message: msg,
      isFirstInGroup,
      isLastInGroup,
      showSenderName:
        options.isGroup &&
        msg.senderId !== options.currentUserId &&
        msg.messageType !== 'system' &&
        isFirstInGroup,
    });
  }

  return entries;
}
