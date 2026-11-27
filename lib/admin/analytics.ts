import type { MessageType } from '@/types/messaging';

export const PRIMARY_ADMIN_EMAIL = 'oniuulhasanoni@gmail.com';

export type AdminReportStatus = 'open' | 'reviewing' | 'resolved' | 'dismissed';

export interface AdminUserRecord {
  uid: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  bio: string;
  onboardingCompleted: boolean;
  discoverableByUsername: boolean;
  showOnline: boolean;
  showLastSeen: boolean;
  isOnline: boolean;
  isSuspended: boolean;
  lastSeenAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AdminConversationRecord {
  id: string;
  type: 'direct' | 'group';
  title: string;
  description: string;
  createdBy: string;
  lastMessageId: string;
  lastMessagePreview: string;
  lastMessageSenderId: string;
  lastMessageSenderName: string;
  lastMessageType: MessageType;
  lastMessageAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AdminReportRecord {
  id: string;
  reporterId: string;
  reportedUserId: string;
  messageId: string;
  reason: 'spam' | 'harassment' | 'impersonation' | 'inappropriate_content' | 'other';
  details: string;
  status: AdminReportStatus;
  reviewedBy: string | null;
  resolutionNote: string;
  createdAt: string;
  updatedAt: string | null;
}

export interface AdminPlatformConfig {
  announcementBanner: string;
  announcementTone: 'info' | 'warning';
  allowNewRegistrations: boolean;
  allowGroupCreation: boolean;
  updatedBy: string;
  updatedAt: string | null;
}

export interface AdminEntryRecord {
  uid: string;
  email: string;
  grantedBy: string;
  createdAt: string;
}

export interface DailyActivityPoint {
  dateKey: string;
  label: string;
  newUsers: number;
  activeConversations: number;
  reports: number;
}

export interface MessageTypeBreakdownItem {
  type: MessageType;
  label: string;
  count: number;
  pct: number;
}

export interface ReportReasonBreakdownItem {
  reason: AdminReportRecord['reason'];
  label: string;
  count: number;
}

export interface AdminDashboardMetrics {
  totalUsers: number;
  onlineUsers: number;
  onboardedUsers: number;
  pendingOnboardingUsers: number;
  discoverableUsers: number;
  suspendedUsers: number;
  newUsersLast24h: number;
  newUsersLast7d: number;
  totalConversations: number;
  directConversations: number;
  groupConversations: number;
  activeConversationsLast24h: number;
  totalReports: number;
  openReports: number;
  resolvedReports: number;
  dailySeries: DailyActivityPoint[];
  messageTypeBreakdown: MessageTypeBreakdownItem[];
  reportReasonBreakdown: ReportReasonBreakdownItem[];
  recentUsers: AdminUserRecord[];
  topActiveConversations: AdminConversationRecord[];
}

export function isPlatformAdminUser(
  user: { email?: string | null; emailVerified?: boolean } | null | undefined,
  hasAdminDoc = false
): boolean {
  if (!user || !user.emailVerified) return false;
  const email = (user.email || '').trim().toLowerCase();
  if (email === PRIMARY_ADMIN_EMAIL) return true;
  return hasAdminDoc;
}

function toDayKey(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function formatDayShort(date: Date): string {
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
}

function safeTimeMs(iso: string | null | undefined): number {
  if (!iso) return 0;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : 0;
}

const MESSAGE_TYPE_LABELS: Record<MessageType, string> = {
  text: 'Text',
  image: 'Images',
  audio: 'Voice notes',
  file: 'Files',
  system: 'System',
};

const REPORT_REASON_LABELS: Record<AdminReportRecord['reason'], string> = {
  spam: 'Spam',
  harassment: 'Harassment',
  impersonation: 'Impersonation',
  inappropriate_content: 'Inappropriate',
  other: 'Other',
};

export function computeAdminDashboardMetrics(
  users: AdminUserRecord[],
  conversations: AdminConversationRecord[],
  reports: AdminReportRecord[],
  nowMs: number = Date.now(),
  days = 7
): AdminDashboardMetrics {
  const dayMs = 24 * 60 * 60 * 1000;
  const cutoff24h = nowMs - dayMs;
  const cutoff7d = nowMs - 7 * dayMs;

  let onlineUsers = 0;
  let onboardedUsers = 0;
  let discoverableUsers = 0;
  let suspendedUsers = 0;
  let newUsersLast24h = 0;
  let newUsersLast7d = 0;

  for (const u of users) {
    if (u.isOnline && !u.isSuspended) onlineUsers += 1;
    if (u.onboardingCompleted) onboardedUsers += 1;
    if (u.discoverableByUsername) discoverableUsers += 1;
    if (u.isSuspended) suspendedUsers += 1;
    const createdMs = safeTimeMs(u.createdAt);
    if (createdMs >= cutoff24h) newUsersLast24h += 1;
    if (createdMs >= cutoff7d) newUsersLast7d += 1;
  }

  let directConversations = 0;
  let groupConversations = 0;
  let activeConversationsLast24h = 0;

  const msgCounts: Record<MessageType, number> = {
    text: 0,
    image: 0,
    audio: 0,
    file: 0,
    system: 0,
  };

  for (const c of conversations) {
    if (c.type === 'group') groupConversations += 1;
    else directConversations += 1;

    const activityMs = safeTimeMs(c.lastMessageAt || c.updatedAt);
    if (activityMs >= cutoff24h) activeConversationsLast24h += 1;

    if (c.lastMessageId) {
      const mType = c.lastMessageType in msgCounts ? c.lastMessageType : 'text';
      msgCounts[mType] += 1;
    }
  }

  let openReports = 0;
  let resolvedReports = 0;
  const reasonCounts: Record<AdminReportRecord['reason'], number> = {
    spam: 0,
    harassment: 0,
    impersonation: 0,
    inappropriate_content: 0,
    other: 0,
  };

  for (const r of reports) {
    if (r.status === 'open' || r.status === 'reviewing') openReports += 1;
    if (r.status === 'resolved' || r.status === 'dismissed') resolvedReports += 1;
    if (r.reason in reasonCounts) {
      reasonCounts[r.reason] += 1;
    }
  }

  // Build daily activity buckets for the last `days` UTC days
  const seriesMap = new Map<string, DailyActivityPoint>();
  const orderedKeys: string[] = [];
  for (let offset = days - 1; offset >= 0; offset -= 1) {
    const dt = new Date(nowMs - offset * dayMs);
    const key = toDayKey(dt);
    orderedKeys.push(key);
    seriesMap.set(key, {
      dateKey: key,
      label: formatDayShort(dt),
      newUsers: 0,
      activeConversations: 0,
      reports: 0,
    });
  }

  for (const u of users) {
    const ms = safeTimeMs(u.createdAt);
    if (!ms) continue;
    const bucket = seriesMap.get(toDayKey(new Date(ms)));
    if (bucket) bucket.newUsers += 1;
  }

  for (const c of conversations) {
    const ms = safeTimeMs(c.lastMessageAt || c.updatedAt || c.createdAt);
    if (!ms) continue;
    const bucket = seriesMap.get(toDayKey(new Date(ms)));
    if (bucket) bucket.activeConversations += 1;
  }

  for (const r of reports) {
    const ms = safeTimeMs(r.createdAt);
    if (!ms) continue;
    const bucket = seriesMap.get(toDayKey(new Date(ms)));
    if (bucket) bucket.reports += 1;
  }

  const dailySeries = orderedKeys.map((k) => seriesMap.get(k)!);

  const totalTypedMessages = Object.values(msgCounts).reduce((acc, n) => acc + n, 0);
  const messageTypeBreakdown: MessageTypeBreakdownItem[] = (
    ['text', 'image', 'audio', 'file', 'system'] as MessageType[]
  ).map((type) => ({
    type,
    label: MESSAGE_TYPE_LABELS[type],
    count: msgCounts[type],
    pct: totalTypedMessages > 0 ? Math.round((msgCounts[type] / totalTypedMessages) * 100) : 0,
  }));

  const reportReasonBreakdown: ReportReasonBreakdownItem[] = (
    ['spam', 'harassment', 'impersonation', 'inappropriate_content', 'other'] as AdminReportRecord['reason'][]
  ).map((reason) => ({
    reason,
    label: REPORT_REASON_LABELS[reason],
    count: reasonCounts[reason],
  }));

  const recentUsers = [...users]
    .sort((a, b) => safeTimeMs(b.createdAt) - safeTimeMs(a.createdAt))
    .slice(0, 6);

  const topActiveConversations = [...conversations]
    .sort(
      (a, b) =>
        safeTimeMs(b.lastMessageAt || b.updatedAt) - safeTimeMs(a.lastMessageAt || a.updatedAt)
    )
    .slice(0, 6);

  return {
    totalUsers: users.length,
    onlineUsers,
    onboardedUsers,
    pendingOnboardingUsers: Math.max(0, users.length - onboardedUsers),
    discoverableUsers,
    suspendedUsers,
    newUsersLast24h,
    newUsersLast7d,
    totalConversations: conversations.length,
    directConversations,
    groupConversations,
    activeConversationsLast24h,
    totalReports: reports.length,
    openReports,
    resolvedReports,
    dailySeries,
    messageTypeBreakdown,
    reportReasonBreakdown,
    recentUsers,
    topActiveConversations,
  };
}
