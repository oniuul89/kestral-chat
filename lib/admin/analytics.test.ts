import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeAdminDashboardMetrics,
  filterAdminGroups,
  filterAdminUsers,
  formatStorageBytes,
  isAuthorizedAdminEmail,
  isPlatformAdminUser,
  PRIMARY_ADMIN_EMAIL,
  type AdminConversationRecord,
  type AdminConversationTelemetry,
  type AdminReportRecord,
  type AdminUserRecord,
} from './analytics';

test('isPlatformAdminUser grants access exclusively to verified mozammelhaquexo@gmail.com and rejects legacy admin', () => {
  assert.equal(PRIMARY_ADMIN_EMAIL, 'mozammelhaquexo@gmail.com');
  assert.equal(isAuthorizedAdminEmail('mozammelhaquexo@gmail.com'), true);
  assert.equal(isAuthorizedAdminEmail('  MOZAMMELHAQUEXO@GMAIL.COM '), true);
  assert.equal(isAuthorizedAdminEmail('oniuulhasanoni@gmail.com'), false);

  assert.equal(
    isPlatformAdminUser({ email: PRIMARY_ADMIN_EMAIL, emailVerified: true }),
    true
  );
  assert.equal(
    isPlatformAdminUser({ email: 'MOZAMMELHAQUEXO@GMAIL.COM', emailVerified: true }),
    true
  );
  assert.equal(
    isPlatformAdminUser({ email: PRIMARY_ADMIN_EMAIL, emailVerified: false }),
    false
  );
  assert.equal(
    isPlatformAdminUser({ email: 'oniuulhasanoni@gmail.com', emailVerified: true }),
    false
  );
  assert.equal(
    isPlatformAdminUser({ email: 'random@gmail.com', emailVerified: true }),
    false
  );
  assert.equal(isPlatformAdminUser(null), false);
});

test('formatStorageBytes formats byte sizes cleanly across units', () => {
  assert.equal(formatStorageBytes(0), '0 B');
  assert.equal(formatStorageBytes(512), '512 B');
  assert.equal(formatStorageBytes(1536), '1.5 KB');
  assert.equal(formatStorageBytes(2 * 1024 * 1024), '2.00 MB');
  assert.equal(formatStorageBytes(1.5 * 1024 * 1024 * 1024), '1.50 GB');
});

test('computeAdminDashboardMetrics aggregates users, groups, messages, storage, and daily series accurately', () => {
  const nowMs = Date.parse('2026-11-26T12:00:00.000Z');

  const users: AdminUserRecord[] = [
    {
      uid: 'u1',
      username: 'mozammel',
      displayName: 'Mozammel',
      email: 'mozammelhaquexo@gmail.com',
      avatarUrl: 'data:image/webp;base64,' + 'A'.repeat(200),
      bio: 'Admin',
      onboardingCompleted: true,
      discoverableByUsername: true,
      showOnline: true,
      showLastSeen: true,
      isOnline: true,
      isSuspended: false,
      lastSeenAt: '2026-11-26T11:55:00.000Z',
      createdAt: '2026-11-26T08:00:00.000Z',
      updatedAt: '2026-11-26T11:55:00.000Z',
    },
    {
      uid: 'u2',
      username: 'maya',
      displayName: 'Maya',
      email: 'maya@example.com',
      avatarUrl: null,
      bio: '',
      onboardingCompleted: false,
      discoverableByUsername: false,
      showOnline: true,
      showLastSeen: true,
      isOnline: false,
      isSuspended: false,
      lastSeenAt: '2026-11-24T10:00:00.000Z',
      createdAt: '2026-11-24T10:00:00.000Z',
      updatedAt: '2026-11-24T10:00:00.000Z',
    },
    {
      uid: 'u3',
      username: 'spammer',
      displayName: 'Spammer',
      email: 'spam@example.com',
      avatarUrl: null,
      bio: '',
      onboardingCompleted: true,
      discoverableByUsername: true,
      showOnline: false,
      showLastSeen: false,
      isOnline: true, // suspended should not count as online
      isSuspended: true,
      lastSeenAt: '2026-11-10T10:00:00.000Z',
      createdAt: '2026-11-10T10:00:00.000Z',
      updatedAt: '2026-11-25T10:00:00.000Z',
    },
  ];

  const conversations: AdminConversationRecord[] = [
    {
      id: 'dm_u1_u2',
      type: 'direct',
      title: '',
      description: '',
      avatarUrl: null,
      createdBy: 'u1',
      lastMessageId: 'm1',
      lastMessagePreview: 'Hello',
      lastMessageSenderId: 'u1',
      lastMessageSenderName: 'Mozammel',
      lastMessageType: 'text',
      lastMessageAt: '2026-11-26T10:00:00.000Z',
      createdAt: '2026-11-25T09:00:00.000Z',
      updatedAt: '2026-11-26T10:00:00.000Z',
    },
    {
      id: 'grp_design',
      type: 'group',
      title: 'Design Team',
      description: 'Product sync',
      avatarUrl: 'data:image/webp;base64,' + 'B'.repeat(100),
      createdBy: 'u1',
      lastMessageId: 'm2',
      lastMessagePreview: 'Voice note',
      lastMessageSenderId: 'u2',
      lastMessageSenderName: 'Maya',
      lastMessageType: 'audio',
      lastMessageAt: '2026-11-26T09:00:00.000Z',
      createdAt: '2026-11-26T07:00:00.000Z',
      updatedAt: '2026-11-26T09:00:00.000Z',
    },
  ];

  const telemetryByConv: Record<string, AdminConversationTelemetry> = {
    dm_u1_u2: {
      conversationId: 'dm_u1_u2',
      memberCount: 2,
      messageCount: 12,
      messagesLast24h: 4,
      messagesLast7d: 12,
      messageBytes: 2400,
      attachmentCount: 1,
      attachmentBytes: 50_000,
      messageTypeCounts: { text: 11, image: 1, audio: 0, file: 0, system: 0 },
      dailyMessageCounts: { '2026-11-26': 4, '2026-11-25': 8 },
    },
    grp_design: {
      conversationId: 'grp_design',
      memberCount: 5,
      messageCount: 8,
      messagesLast24h: 8,
      messagesLast7d: 8,
      messageBytes: 1600,
      attachmentCount: 2,
      attachmentBytes: 120_000,
      messageTypeCounts: { text: 5, image: 0, audio: 2, file: 0, system: 1 },
      dailyMessageCounts: { '2026-11-26': 8 },
    },
  };

  const reports: AdminReportRecord[] = [
    {
      id: 'r1',
      reporterId: 'u1',
      reportedUserId: 'u3',
      messageId: 'm9',
      reason: 'spam',
      details: 'Repeated unsolicited links',
      status: 'open',
      reviewedBy: null,
      resolutionNote: '',
      createdAt: '2026-11-26T09:00:00.000Z',
      updatedAt: null,
    },
    {
      id: 'r2',
      reporterId: 'u2',
      reportedUserId: 'u3',
      messageId: '',
      reason: 'harassment',
      details: 'Resolved warning',
      status: 'resolved',
      reviewedBy: 'u1',
      resolutionNote: 'User suspended',
      createdAt: '2026-11-25T09:00:00.000Z',
      updatedAt: '2026-11-25T12:00:00.000Z',
    },
  ];

  const metrics = computeAdminDashboardMetrics(
    users,
    conversations,
    reports,
    telemetryByConv,
    nowMs,
    7
  );

  assert.equal(metrics.totalUsers, 3);
  assert.equal(metrics.onlineUsers, 1);
  assert.equal(metrics.onboardedUsers, 2);
  assert.equal(metrics.pendingOnboardingUsers, 1);
  assert.equal(metrics.suspendedUsers, 1);
  assert.equal(metrics.newUsersLast24h, 1);
  assert.equal(metrics.newUsersLast7d, 2);
  assert.equal(metrics.newUsersLast30d, 3);

  assert.equal(metrics.totalConversations, 2);
  assert.equal(metrics.directConversations, 1);
  assert.equal(metrics.groupConversations, 1);
  assert.equal(metrics.newGroupsLast24h, 1);
  assert.equal(metrics.newGroupsLast7d, 1);
  assert.equal(metrics.totalMessages, 20);
  assert.equal(metrics.messagesLast24h, 12);
  assert.equal(metrics.messagesLast7d, 20);

  assert.equal(metrics.storageSummary.attachmentsBytes, 170_000);
  assert.equal(metrics.storageSummary.messagesBytes, 4_000);
  assert.equal(metrics.storageSummary.attachmentCount, 3);
  assert.ok(metrics.storageSummary.avatarsBytes > 300);
  assert.ok(metrics.storageSummary.totalBytes > 174_000);
  assert.equal(metrics.storageSummary.topConversations[0].id, 'grp_design');

  assert.equal(metrics.dailySeries.length, 7);
  const todayBucket = metrics.dailySeries[6];
  assert.equal(todayBucket.dateKey, '2026-11-26');
  assert.equal(todayBucket.newUsers, 1);
  assert.equal(todayBucket.newGroups, 1);
  assert.equal(todayBucket.messages, 12);
  assert.equal(todayBucket.reports, 1);

  assert.equal(filterAdminUsers(users, 'maya@example', 'all').length, 1);
  assert.equal(filterAdminUsers(users, '', 'suspended').length, 1);
  assert.equal(filterAdminGroups(conversations, 'design').length, 1);
  assert.equal(filterAdminGroups(conversations, 'nonexistent').length, 0);
});
