import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeAdminDashboardMetrics,
  isPlatformAdminUser,
  PRIMARY_ADMIN_EMAIL,
  type AdminConversationRecord,
  type AdminReportRecord,
  type AdminUserRecord,
} from './analytics';

test('isPlatformAdminUser grants access exclusively to verified primary admin or verified explicit admin doc', () => {
  assert.equal(
    isPlatformAdminUser({ email: PRIMARY_ADMIN_EMAIL, emailVerified: true }, false),
    true
  );
  assert.equal(
    isPlatformAdminUser({ email: 'ONIUULHASANONI@GMAIL.COM', emailVerified: true }, false),
    true
  );
  assert.equal(
    isPlatformAdminUser({ email: PRIMARY_ADMIN_EMAIL, emailVerified: false }, false),
    false
  );
  assert.equal(
    isPlatformAdminUser({ email: 'random@gmail.com', emailVerified: true }, false),
    false
  );
  assert.equal(
    isPlatformAdminUser({ email: 'coadmin@gmail.com', emailVerified: true }, true),
    true
  );
  assert.equal(isPlatformAdminUser(null, true), false);
});

test('computeAdminDashboardMetrics aggregates users, conversations, reports, and daily series accurately', () => {
  const nowMs = Date.parse('2026-11-26T12:00:00.000Z');

  const users: AdminUserRecord[] = [
    {
      uid: 'u1',
      username: 'oni',
      displayName: 'Oni',
      avatarUrl: null,
      bio: '',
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
      createdBy: 'u1',
      lastMessageId: 'm1',
      lastMessagePreview: 'Hello',
      lastMessageSenderId: 'u1',
      lastMessageSenderName: 'Oni',
      lastMessageType: 'text',
      lastMessageAt: '2026-11-26T10:00:00.000Z',
      createdAt: '2026-11-25T09:00:00.000Z',
      updatedAt: '2026-11-26T10:00:00.000Z',
    },
    {
      id: 'grp_design',
      type: 'group',
      title: 'Design Team',
      description: 'Sync',
      createdBy: 'u1',
      lastMessageId: 'm2',
      lastMessagePreview: 'Voice note',
      lastMessageSenderId: 'u2',
      lastMessageSenderName: 'Maya',
      lastMessageType: 'audio',
      lastMessageAt: '2026-11-24T09:00:00.000Z',
      createdAt: '2026-11-22T09:00:00.000Z',
      updatedAt: '2026-11-24T09:00:00.000Z',
    },
  ];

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

  const metrics = computeAdminDashboardMetrics(users, conversations, reports, nowMs, 7);

  assert.equal(metrics.totalUsers, 3);
  assert.equal(metrics.onlineUsers, 1);
  assert.equal(metrics.onboardedUsers, 2);
  assert.equal(metrics.pendingOnboardingUsers, 1);
  assert.equal(metrics.discoverableUsers, 2);
  assert.equal(metrics.suspendedUsers, 1);
  assert.equal(metrics.newUsersLast24h, 1);
  assert.equal(metrics.newUsersLast7d, 2);

  assert.equal(metrics.totalConversations, 2);
  assert.equal(metrics.directConversations, 1);
  assert.equal(metrics.groupConversations, 1);
  assert.equal(metrics.activeConversationsLast24h, 1);

  assert.equal(metrics.totalReports, 2);
  assert.equal(metrics.openReports, 1);
  assert.equal(metrics.resolvedReports, 1);

  assert.equal(metrics.dailySeries.length, 7);
  const todayBucket = metrics.dailySeries[6];
  assert.equal(todayBucket.dateKey, '2026-11-26');
  assert.equal(todayBucket.newUsers, 1);
  assert.equal(todayBucket.activeConversations, 1);
  assert.equal(todayBucket.reports, 1);

  const textMsg = metrics.messageTypeBreakdown.find((m) => m.type === 'text');
  const audioMsg = metrics.messageTypeBreakdown.find((m) => m.type === 'audio');
  assert.equal(textMsg?.pct, 50);
  assert.equal(audioMsg?.pct, 50);
  assert.equal(metrics.recentUsers[0].uid, 'u1');
});
