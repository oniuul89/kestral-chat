import type { MessageType } from '@/types/messaging';

export const PRIMARY_ADMIN_EMAIL = 'mozammelhaquexo@gmail.com';

export type AdminReportStatus = 'open' | 'reviewing' | 'resolved' | 'dismissed';

export interface AdminUserRecord {
  uid: string;
  username: string;
  displayName: string;
  email?: string | null;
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
  avatarUrl?: string | null;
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

export interface AdminGroupMemberRecord {
  userId: string;
  conversationId: string;
  displayName: string;
  username: string;
  avatarUrl: string | null;
  role: 'owner' | 'admin' | 'member';
  joinedAt: string;
}

export interface AdminConversationTelemetry {
  conversationId: string;
  memberCount: number;
  messageCount: number;
  messagesLast24h: number;
  messagesLast7d: number;
  messageBytes: number;
  attachmentCount: number;
  attachmentBytes: number;
  prunableMessageCount?: number;
  prunableAttachmentCount?: number;
  prunableBytes?: number;
  preservedMessageCount?: number;
  preservedAttachmentCount?: number;
  preservedBytes?: number;
  messageTypeCounts: Record<MessageType, number>;
  dailyMessageCounts: Record<string, number>;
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

export interface DailyActivityPoint {
  dateKey: string;
  label: string;
  newUsers: number;
  newGroups: number;
  messages: number;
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

export interface StorageCategoryItem {
  id: 'attachments' | 'avatars' | 'messages' | 'records';
  label: string;
  bytes: number;
  pct: number;
  detail: string;
}

export interface ConversationStorageRankItem {
  id: string;
  title: string;
  type: 'direct' | 'group';
  memberCount: number;
  messageCount: number;
  attachmentCount: number;
  totalBytes: number;
  prunableBytes: number;
  prunableMessages: number;
  prunableAttachments: number;
}

export interface AdminStorageSummary {
  totalBytes: number;
  attachmentsBytes: number;
  avatarsBytes: number;
  messagesBytes: number;
  recordsBytes: number;
  attachmentCount: number;
  prunableMessageCount: number;
  prunableAttachmentCount: number;
  prunableBytes: number;
  preservedMessageCount: number;
  preservedAttachmentCount: number;
  preservedBytes: number;
  categories: StorageCategoryItem[];
  topConversations: ConversationStorageRankItem[];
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
  newUsersLast30d: number;
  totalConversations: number;
  directConversations: number;
  groupConversations: number;
  newGroupsLast24h: number;
  newGroupsLast7d: number;
  activeConversationsLast24h: number;
  totalMessages: number;
  messagesLast24h: number;
  messagesLast7d: number;
  totalReports: number;
  openReports: number;
  resolvedReports: number;
  dailySeries: DailyActivityPoint[];
  messageTypeBreakdown: MessageTypeBreakdownItem[];
  reportReasonBreakdown: ReportReasonBreakdownItem[];
  storageSummary: AdminStorageSummary;
  recentUsers: AdminUserRecord[];
  recentGroups: AdminConversationRecord[];
  topActiveConversations: AdminConversationRecord[];
}

export function normalizeEmail(email: string | null | undefined): string {
  return (email ?? '').trim().toLowerCase();
}

export function isAuthorizedAdminEmail(email: string | null | undefined): boolean {
  return normalizeEmail(email) === PRIMARY_ADMIN_EMAIL;
}

export function isPlatformAdminUser(
  user: { email?: string | null; emailVerified?: boolean } | null | undefined
): boolean {
  if (!user || !user.emailVerified) return false;
  return isAuthorizedAdminEmail(user.email);
}

export function toUtcDayKey(date: Date): string {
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

export function estimateUtf8Bytes(input: unknown): number {
  if (input == null) return 0;
  if (typeof input === 'string') {
    if (typeof TextEncoder !== 'undefined') {
      return new TextEncoder().encode(input).byteLength;
    }
    return Buffer.byteLength(input, 'utf8');
  }
  try {
    const serialized = JSON.stringify(input);
    if (!serialized) return 0;
    if (typeof TextEncoder !== 'undefined') {
      return new TextEncoder().encode(serialized).byteLength;
    }
    return Buffer.byteLength(serialized, 'utf8');
  } catch {
    return 0;
  }
}

export function formatStorageBytes(bytes: number): string {
  const safe = Number.isFinite(bytes) && bytes > 0 ? bytes : 0;
  if (safe < 1024) return `${Math.round(safe)} B`;
  const kb = safe / 1024;
  if (kb < 1024) return `${kb >= 100 ? kb.toFixed(0) : kb.toFixed(1)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb >= 100 ? mb.toFixed(0) : mb.toFixed(2)} MB`;
  const gb = mb / 1024;
  return `${gb.toFixed(2)} GB`;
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

export function filterAdminUsers(
  users: AdminUserRecord[],
  query: string,
  statusFilter: 'all' | 'online' | 'pending' | 'suspended'
): AdminUserRecord[] {
  const q = query.trim().toLowerCase();
  return [...users]
    .sort((a, b) => safeTimeMs(b.createdAt) - safeTimeMs(a.createdAt))
    .filter((u) => {
      if (statusFilter === 'online' && (!u.isOnline || u.isSuspended)) return false;
      if (statusFilter === 'pending' && u.onboardingCompleted) return false;
      if (statusFilter === 'suspended' && !u.isSuspended) return false;
      if (!q) return true;
      return (
        u.displayName.toLowerCase().includes(q) ||
        u.username.toLowerCase().includes(q) ||
        (u.email ?? '').toLowerCase().includes(q) ||
        u.uid.toLowerCase().includes(q)
      );
    });
}

export function filterAdminGroups(
  conversations: AdminConversationRecord[],
  query: string
): AdminConversationRecord[] {
  const q = query.trim().toLowerCase();
  return conversations
    .filter((c) => c.type === 'group')
    .sort((a, b) => safeTimeMs(b.createdAt) - safeTimeMs(a.createdAt))
    .filter((g) => {
      if (!q) return true;
      return (
        g.title.toLowerCase().includes(q) ||
        g.description.toLowerCase().includes(q) ||
        g.id.toLowerCase().includes(q)
      );
    });
}

export function computeAdminDashboardMetrics(
  users: AdminUserRecord[],
  conversations: AdminConversationRecord[],
  reports: AdminReportRecord[],
  telemetryByConv: Record<string, AdminConversationTelemetry> = {},
  nowMs: number = Date.now(),
  days = 7
): AdminDashboardMetrics {
  const dayMs = 24 * 60 * 60 * 1000;
  const cutoff24h = nowMs - dayMs;
  const cutoff7d = nowMs - 7 * dayMs;
  const cutoff30d = nowMs - 30 * dayMs;

  let onlineUsers = 0;
  let onboardedUsers = 0;
  let discoverableUsers = 0;
  let suspendedUsers = 0;
  let newUsersLast24h = 0;
  let newUsersLast7d = 0;
  let newUsersLast30d = 0;
  let avatarsBytes = 0;
  let recordsBytes = 0;

  for (const u of users) {
    if (u.isOnline && !u.isSuspended) onlineUsers += 1;
    if (u.onboardingCompleted) onboardedUsers += 1;
    if (u.discoverableByUsername) discoverableUsers += 1;
    if (u.isSuspended) suspendedUsers += 1;
    const createdMs = safeTimeMs(u.createdAt);
    if (createdMs >= cutoff24h) newUsersLast24h += 1;
    if (createdMs >= cutoff7d) newUsersLast7d += 1;
    if (createdMs >= cutoff30d) newUsersLast30d += 1;

    if (u.avatarUrl) {
      avatarsBytes += estimateUtf8Bytes(u.avatarUrl);
    }
    recordsBytes += estimateUtf8Bytes({
      uid: u.uid,
      username: u.username,
      displayName: u.displayName,
      email: u.email ?? '',
      bio: u.bio,
      createdAt: u.createdAt,
      updatedAt: u.updatedAt,
    });
  }

  let directConversations = 0;
  let groupConversations = 0;
  let newGroupsLast24h = 0;
  let newGroupsLast7d = 0;
  let activeConversationsLast24h = 0;
  let totalMessages = 0;
  let messagesLast24h = 0;
  let messagesLast7d = 0;
  let messagesBytes = 0;
  let attachmentsBytes = 0;
  let attachmentCount = 0;
  let prunableMessageCount = 0;
  let prunableAttachmentCount = 0;
  let prunableBytes = 0;
  let preservedMessageCount = 0;
  let preservedAttachmentCount = 0;
  let preservedBytes = 0;

  const hasDetailedTelemetry = Object.keys(telemetryByConv).length > 0;

  const msgCounts: Record<MessageType, number> = {
    text: 0,
    image: 0,
    audio: 0,
    file: 0,
    system: 0,
  };

  const convStorageList: ConversationStorageRankItem[] = [];

  for (const c of conversations) {
    if (c.type === 'group') {
      groupConversations += 1;
      const createdMs = safeTimeMs(c.createdAt);
      if (createdMs >= cutoff24h) newGroupsLast24h += 1;
      if (createdMs >= cutoff7d) newGroupsLast7d += 1;
    } else {
      directConversations += 1;
    }

    const activityMs = safeTimeMs(c.lastMessageAt || c.updatedAt);
    if (activityMs >= cutoff24h) activeConversationsLast24h += 1;

    const convAvatarBytes = c.avatarUrl ? estimateUtf8Bytes(c.avatarUrl) : 0;
    avatarsBytes += convAvatarBytes;

    const convRecordBytes = estimateUtf8Bytes({
      id: c.id,
      type: c.type,
      title: c.title,
      description: c.description,
      createdBy: c.createdBy,
      lastMessagePreview: c.lastMessagePreview,
      createdAt: c.createdAt,
      updatedAt: c.updatedAt,
    });
    recordsBytes += convRecordBytes;

    const tel = telemetryByConv[c.id];
    if (tel) {
      totalMessages += tel.messageCount;
      messagesLast24h += tel.messagesLast24h;
      messagesLast7d += tel.messagesLast7d;
      messagesBytes += tel.messageBytes;
      attachmentsBytes += tel.attachmentBytes;
      attachmentCount += tel.attachmentCount;
      prunableMessageCount += tel.prunableMessageCount ?? 0;
      prunableAttachmentCount += tel.prunableAttachmentCount ?? 0;
      prunableBytes += tel.prunableBytes ?? 0;
      preservedMessageCount += tel.preservedMessageCount ?? 0;
      preservedAttachmentCount += tel.preservedAttachmentCount ?? 0;
      preservedBytes += tel.preservedBytes ?? 0;

      for (const mType of ['text', 'image', 'audio', 'file', 'system'] as MessageType[]) {
        msgCounts[mType] += tel.messageTypeCounts[mType] ?? 0;
      }

      convStorageList.push({
        id: c.id,
        title: c.type === 'group' ? c.title || 'Untitled Group' : `Direct chat (${c.id.slice(0, 10)})`,
        type: c.type,
        memberCount: tel.memberCount,
        messageCount: tel.messageCount,
        attachmentCount: tel.attachmentCount,
        totalBytes: convRecordBytes + convAvatarBytes + tel.messageBytes + tel.attachmentBytes,
        prunableBytes: tel.prunableBytes ?? 0,
        prunableMessages: tel.prunableMessageCount ?? 0,
        prunableAttachments: tel.prunableAttachmentCount ?? 0,
      });
    } else {
      if (!hasDetailedTelemetry && c.lastMessageId) {
        const mType = c.lastMessageType in msgCounts ? c.lastMessageType : 'text';
        msgCounts[mType] += 1;
      }
      convStorageList.push({
        id: c.id,
        title: c.type === 'group' ? c.title || 'Untitled Group' : `Direct chat (${c.id.slice(0, 10)})`,
        type: c.type,
        memberCount: 0,
        messageCount: 0,
        attachmentCount: 0,
        totalBytes: convRecordBytes + convAvatarBytes,
        prunableBytes: 0,
        prunableMessages: 0,
        prunableAttachments: 0,
      });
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
    recordsBytes += estimateUtf8Bytes(r);
  }

  // Build daily activity buckets for the last `days` UTC days
  const seriesMap = new Map<string, DailyActivityPoint>();
  const orderedKeys: string[] = [];
  for (let offset = days - 1; offset >= 0; offset -= 1) {
    const dt = new Date(nowMs - offset * dayMs);
    const key = toUtcDayKey(dt);
    orderedKeys.push(key);
    seriesMap.set(key, {
      dateKey: key,
      label: formatDayShort(dt),
      newUsers: 0,
      newGroups: 0,
      messages: 0,
      activeConversations: 0,
      reports: 0,
    });
  }

  for (const u of users) {
    const ms = safeTimeMs(u.createdAt);
    if (!ms) continue;
    const bucket = seriesMap.get(toUtcDayKey(new Date(ms)));
    if (bucket) bucket.newUsers += 1;
  }

  for (const c of conversations) {
    if (c.type === 'group') {
      const createdMs = safeTimeMs(c.createdAt);
      if (createdMs) {
        const gBucket = seriesMap.get(toUtcDayKey(new Date(createdMs)));
        if (gBucket) gBucket.newGroups += 1;
      }
    }
    const ms = safeTimeMs(c.lastMessageAt || c.updatedAt || c.createdAt);
    if (ms) {
      const bucket = seriesMap.get(toUtcDayKey(new Date(ms)));
      if (bucket) bucket.activeConversations += 1;
    }

    const tel = telemetryByConv[c.id];
    if (tel?.dailyMessageCounts) {
      for (const [dayKey, count] of Object.entries(tel.dailyMessageCounts)) {
        const bucket = seriesMap.get(dayKey);
        if (bucket) bucket.messages += count;
      }
    }
  }

  for (const r of reports) {
    const ms = safeTimeMs(r.createdAt);
    if (!ms) continue;
    const bucket = seriesMap.get(toUtcDayKey(new Date(ms)));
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

  const totalBytes = attachmentsBytes + avatarsBytes + messagesBytes + recordsBytes;
  const pctOf = (part: number) => (totalBytes > 0 ? Math.round((part / totalBytes) * 100) : 0);

  const storageSummary: AdminStorageSummary = {
    totalBytes,
    attachmentsBytes,
    avatarsBytes,
    messagesBytes,
    recordsBytes,
    attachmentCount,
    prunableMessageCount,
    prunableAttachmentCount,
    prunableBytes,
    preservedMessageCount,
    preservedAttachmentCount,
    preservedBytes,
    categories: [
      {
        id: 'attachments',
        label: 'Media & file attachments',
        bytes: attachmentsBytes,
        pct: pctOf(attachmentsBytes),
        detail: `${attachmentCount.toLocaleString()} stored file${attachmentCount === 1 ? '' : 's'}`,
      },
      {
        id: 'avatars',
        label: 'Profile & group avatars',
        bytes: avatarsBytes,
        pct: pctOf(avatarsBytes),
        detail: 'Encoded user & group images',
      },
      {
        id: 'messages',
        label: 'Message payloads',
        bytes: messagesBytes,
        pct: pctOf(messagesBytes),
        detail: `${totalMessages.toLocaleString()} persisted message${totalMessages === 1 ? '' : 's'}`,
      },
      {
        id: 'records',
        label: 'Directory & metadata',
        bytes: recordsBytes,
        pct: pctOf(recordsBytes),
        detail: `${users.length.toLocaleString()} users · ${conversations.length.toLocaleString()} threads`,
      },
    ],
    topConversations: [...convStorageList]
      .sort((a, b) => b.totalBytes - a.totalBytes)
      .slice(0, 8),
  };

  const recentUsers = [...users]
    .sort((a, b) => safeTimeMs(b.createdAt) - safeTimeMs(a.createdAt))
    .slice(0, 6);

  const recentGroups = conversations
    .filter((c) => c.type === 'group')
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
    newUsersLast30d,
    totalConversations: conversations.length,
    directConversations,
    groupConversations,
    newGroupsLast24h,
    newGroupsLast7d,
    activeConversationsLast24h,
    totalMessages,
    messagesLast24h,
    messagesLast7d,
    totalReports: reports.length,
    openReports,
    resolvedReports,
    dailySeries,
    messageTypeBreakdown,
    reportReasonBreakdown,
    storageSummary,
    recentUsers,
    recentGroups,
    topActiveConversations,
  };
}
