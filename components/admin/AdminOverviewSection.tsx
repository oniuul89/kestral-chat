'use client';

import React, { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowUpRight,
  HardDrive,
  MessageSquare,
  MessagesSquare,
  Users,
} from 'lucide-react';
import { UserAvatar } from '@/components/ui/UserAvatar';
import {
  formatStorageBytes,
  type AdminConversationTelemetry,
  type AdminDashboardMetrics,
} from '@/lib/admin/analytics';
import {
  computeStorageQuotaStatus,
  DEFAULT_RETENTION_POLICY,
  type AdminRetentionPolicy,
} from '@/lib/admin/retention';

interface AdminOverviewSectionProps {
  metrics: AdminDashboardMetrics;
  telemetryByConv: Record<string, AdminConversationTelemetry>;
  deepSyncing: boolean;
  retentionPolicy?: AdminRetentionPolicy;
  onNavigate: (section: 'users' | 'groups' | 'storage') => void;
}

function formatShortDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

export function AdminOverviewSection({
  metrics,
  telemetryByConv,
  deepSyncing,
  retentionPolicy = DEFAULT_RETENTION_POLICY,
  onNavigate,
}: AdminOverviewSectionProps) {
  const [chartMetric, setChartMetric] = useState<'messages' | 'newUsers' | 'newGroups'>('messages');

  const quotaStatus = useMemo(
    () =>
      computeStorageQuotaStatus(metrics.storageSummary.totalBytes, retentionPolicy.quotaBytes),
    [metrics.storageSummary.totalBytes, retentionPolicy.quotaBytes]
  );

  const maxChartVal = Math.max(
    1,
    ...metrics.dailySeries.map((d) =>
      chartMetric === 'messages'
        ? d.messages
        : chartMetric === 'newUsers'
          ? d.newUsers
          : d.newGroups
    )
  );

  const chartHeadlineTotal =
    chartMetric === 'messages'
      ? metrics.messagesLast7d
      : chartMetric === 'newUsers'
        ? metrics.newUsersLast7d
        : metrics.newGroupsLast7d;

  return (
    <div className="space-y-6" data-testid="admin-overview-section">
      {/* Primary 4-Column KPI Strip */}
      <section
        aria-label="Platform Key Metrics"
        className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4"
      >
        <KpiSurface
          index={0}
          label="Total Users"
          value={metrics.totalUsers.toLocaleString()}
          delta={`+${metrics.newUsersLast7d} this week · +${metrics.newUsersLast24h} today`}
          footer={`${metrics.onlineUsers} online now · ${metrics.suspendedUsers} suspended`}
          icon={Users}
          onOpen={() => onNavigate('users')}
        />
        <KpiSurface
          index={1}
          label="Groups Created"
          value={metrics.groupConversations.toLocaleString()}
          delta={`+${metrics.newGroupsLast7d} this week · +${metrics.newGroupsLast24h} today`}
          footer={`${metrics.directConversations} direct threads · ${metrics.activeConversationsLast24h} active 24h`}
          icon={MessagesSquare}
          onOpen={() => onNavigate('groups')}
        />
        <KpiSurface
          index={2}
          label="Messages Sent"
          value={
            deepSyncing && metrics.totalMessages === 0
              ? '…'
              : metrics.totalMessages.toLocaleString()
          }
          delta={`+${metrics.messagesLast7d.toLocaleString()} last 7d · +${metrics.messagesLast24h.toLocaleString()} today`}
          footer={`Across ${metrics.totalConversations.toLocaleString()} total conversations`}
          icon={MessageSquare}
        />
        <KpiSurface
          index={3}
          label="Storage Used"
          value={formatStorageBytes(quotaStatus.usedBytes)}
          delta={`${quotaStatus.usedPct.toFixed(1)}% of ${formatStorageBytes(quotaStatus.quotaBytes)} · ${formatStorageBytes(quotaStatus.remainingBytes)} free`}
          footer={
            retentionPolicy.enabled
              ? `Auto-clean every ${retentionPolicy.cycleDays}d · Keeps last ${retentionPolicy.keepRecentDays}d`
              : 'Auto-cleanup paused · Click to manage'
          }
          icon={HardDrive}
          onOpen={() => onNavigate('storage')}
        />
      </section>

      {/* Main Analytics Split: 7-Day Activity Chart + Storage & Content Breakdown */}
      <section className="grid grid-cols-1 xl:grid-cols-[1.45fr_1fr] gap-5">
        <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-workspace)] p-5 sm:p-6 flex flex-col justify-between gap-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h2 className="font-display text-base font-semibold text-[var(--text-primary)]">
                7-Day Platform Activity
              </h2>
              <p className="text-xs text-[var(--text-muted)] mt-0.5">
                Daily volume over the last 7 UTC days
              </p>
            </div>

            <div className="flex items-center gap-1 p-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)]">
              {(
                [
                  { id: 'messages', label: 'Messages' },
                  { id: 'newUsers', label: 'New Users' },
                  { id: 'newGroups', label: 'New Groups' },
                ] as const
              ).map((tab) => {
                const isSelected = chartMetric === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setChartMetric(tab.id)}
                    className={`relative px-2.5 py-1 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      isSelected
                        ? 'text-[var(--text-primary)]'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {isSelected && (
                      <motion.span
                        layoutId="overview-chart-tab"
                        transition={{ type: 'spring', stiffness: 460, damping: 36 }}
                        className="absolute inset-0 rounded-md bg-[var(--bg-workspace)] shadow-2xs border border-[var(--border-hairline)]"
                      />
                    )}
                    <span className="relative z-10">{tab.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex items-baseline justify-between border-b border-[var(--border-hairline)] pb-3">
            <span className="text-xs text-[var(--text-secondary)]">
              {chartMetric === 'messages'
                ? 'Total messages sent in window'
                : chartMetric === 'newUsers'
                  ? 'New accounts registered in window'
                  : 'New group spaces opened in window'}
            </span>
            <span className="font-display text-2xl font-bold font-mono-tabular text-[var(--text-primary)]">
              {chartHeadlineTotal.toLocaleString()}
            </span>
          </div>

          <div className="h-48 pt-2 flex items-end gap-2 sm:gap-4">
            {metrics.dailySeries.map((day, idx) => {
              const val =
                chartMetric === 'messages'
                  ? day.messages
                  : chartMetric === 'newUsers'
                    ? day.newUsers
                    : day.newGroups;
              const pct = Math.round((val / maxChartVal) * 100);
              return (
                <div
                  key={`${chartMetric}-${day.dateKey}`}
                  className="flex-1 h-full flex flex-col justify-end items-center gap-2 min-w-0"
                >
                  <span className="text-[11px] font-mono-tabular font-semibold text-[var(--text-secondary)]">
                    {val.toLocaleString()}
                  </span>
                  <div className="w-full max-w-[38px] flex-1 flex items-end">
                    <motion.div
                      initial={{ scaleY: 0 }}
                      animate={{ scaleY: 1 }}
                      transition={{
                        duration: 0.38,
                        delay: idx * 0.03,
                        ease: [0.16, 1, 0.3, 1],
                      }}
                      title={`${day.label}: ${val}`}
                      style={{
                        height: `${val > 0 ? Math.max(10, pct) : 4}%`,
                        transformOrigin: 'bottom',
                      }}
                      className={`w-full rounded-t-md ${
                        val > 0
                          ? 'bg-[var(--accent-primary)]'
                          : 'bg-[var(--border-hairline)]/80'
                      }`}
                    />
                  </div>
                  <span className="text-[11px] text-[var(--text-muted)] whitespace-nowrap">
                    {day.label}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Storage & Message Composition Panel */}
        <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-workspace)] p-5 sm:p-6 flex flex-col justify-between gap-6">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="font-display text-base font-semibold text-[var(--text-primary)]">
                Storage Footprint
              </h2>
              <p className="text-xs text-[var(--text-muted)] mt-0.5">
                {formatStorageBytes(quotaStatus.usedBytes)} used of{' '}
                {formatStorageBytes(quotaStatus.quotaBytes)} quota
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('storage')}
              className="text-xs font-semibold text-[var(--accent-primary)] hover:underline inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>Manage</span>
              <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>

          <div className="space-y-4">
            {metrics.storageSummary.categories.map((cat, idx) => (
              <div key={cat.id} className="space-y-1.5">
                <div className="flex items-baseline justify-between gap-2 text-xs">
                  <span className="font-medium text-[var(--text-primary)] truncate">
                    {cat.label}
                  </span>
                  <span className="font-mono-tabular font-semibold text-[var(--text-primary)] shrink-0">
                    {formatStorageBytes(cat.bytes)}{' '}
                    <span className="text-[var(--text-muted)] font-normal">({cat.pct}%)</span>
                  </span>
                </div>
                <div className="h-2 rounded-full bg-[var(--bg-surface)] overflow-hidden">
                  <motion.div
                    initial={{ scaleX: 0 }}
                    animate={{ scaleX: 1 }}
                    transition={{
                      duration: 0.42,
                      delay: 0.06 + idx * 0.04,
                      ease: [0.16, 1, 0.3, 1],
                    }}
                    style={{
                      width: `${cat.bytes > 0 ? Math.max(3, cat.pct) : 0}%`,
                      transformOrigin: 'left',
                    }}
                    className="h-full rounded-full bg-[var(--accent-primary)]"
                  />
                </div>
                <p className="text-[11px] text-[var(--text-muted)]">{cat.detail}</p>
              </div>
            ))}
          </div>

          <div className="pt-4 border-t border-[var(--border-hairline)]">
            <p className="text-xs font-semibold text-[var(--text-secondary)] mb-2.5">
              Message Types
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-2 text-xs">
              {metrics.messageTypeBreakdown
                .filter((m) => m.type !== 'system' || m.count > 0)
                .map((item) => (
                  <div key={item.type} className="flex items-center justify-between gap-2">
                    <span className="text-[var(--text-secondary)]">{item.label}</span>
                    <span className="font-mono-tabular font-semibold text-[var(--text-primary)]">
                      {item.count.toLocaleString()}
                    </span>
                  </div>
                ))}
            </div>
          </div>
        </div>
      </section>

      {/* Bottom Split: Recent Users + Recent Groups */}
      <section className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        {/* Recent Signups */}
        <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-workspace)] overflow-hidden">
          <div className="px-5 py-4 border-b border-[var(--border-hairline)] flex items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-sm font-semibold text-[var(--text-primary)]">
                Recent Users
              </h2>
              <p className="text-xs text-[var(--text-muted)]">
                Newest accounts added to Kestrel
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('users')}
              className="text-xs font-semibold text-[var(--accent-primary)] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              Manage all
            </button>
          </div>

          {metrics.recentUsers.length === 0 ? (
            <div className="p-8 text-center text-xs text-[var(--text-muted)]">
              No registered users yet.
            </div>
          ) : (
            <div className="divide-y divide-[var(--border-hairline)]">
              {metrics.recentUsers.map((u) => (
                <div
                  key={u.uid}
                  className="px-5 py-3 flex items-center justify-between gap-3 hover:bg-[var(--bg-canvas)]/70 transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <UserAvatar
                      name={u.displayName}
                      avatarUrl={u.avatarUrl}
                      size="sm"
                      isOnline={u.isOnline && !u.isSuspended}
                    />
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-[var(--text-primary)] truncate">
                        {u.displayName}
                      </p>
                      <p className="text-xs text-[var(--text-muted)] truncate">
                        @{u.username}
                        {u.email ? ` · ${u.email}` : ''}
                      </p>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-xs font-mono-tabular text-[var(--text-secondary)]">
                      {formatShortDate(u.createdAt)}
                    </p>
                    <p
                      className={`text-[11px] font-medium ${
                        u.isSuspended
                          ? 'text-[var(--status-danger)]'
                          : u.isOnline
                            ? 'text-[var(--status-online)]'
                            : 'text-[var(--text-muted)]'
                      }`}
                    >
                      {u.isSuspended ? 'Suspended' : u.isOnline ? 'Online' : 'Offline'}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Recent Groups */}
        <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-workspace)] overflow-hidden">
          <div className="px-5 py-4 border-b border-[var(--border-hairline)] flex items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-sm font-semibold text-[var(--text-primary)]">
                Recent Groups
              </h2>
              <p className="text-xs text-[var(--text-muted)]">
                Latest group chat spaces created
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('groups')}
              className="text-xs font-semibold text-[var(--accent-primary)] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              Manage all
            </button>
          </div>

          {metrics.recentGroups.length === 0 ? (
            <div className="p-8 text-center text-xs text-[var(--text-muted)]">
              No groups have been created yet.
            </div>
          ) : (
            <div className="divide-y divide-[var(--border-hairline)]">
              {metrics.recentGroups.map((g) => {
                const tel = telemetryByConv[g.id];
                return (
                  <div
                    key={g.id}
                    className="px-5 py-3 flex items-center justify-between gap-3 hover:bg-[var(--bg-canvas)]/70 transition-colors"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <UserAvatar
                        name={g.title || 'Group'}
                        avatarUrl={g.avatarUrl ?? null}
                        size="sm"
                      />
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-[var(--text-primary)] truncate">
                          {g.title || 'Untitled Group'}
                        </p>
                        <p className="text-xs text-[var(--text-muted)] truncate">
                          {g.description || 'No description'}
                        </p>
                      </div>
                    </div>
                    <div className="text-right shrink-0 font-mono-tabular">
                      <p className="text-xs font-medium text-[var(--text-primary)]">
                        {tel ? `${tel.memberCount} members` : '—'}
                      </p>
                      <p className="text-[11px] text-[var(--text-muted)]">
                        {tel ? `${tel.messageCount} msgs` : formatShortDate(g.createdAt)}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}

function KpiSurface({
  index,
  label,
  value,
  delta,
  footer,
  icon: Icon,
  onOpen,
}: {
  index: number;
  label: string;
  value: string;
  delta: string;
  footer: string;
  icon: React.ComponentType<{ className?: string }>;
  onOpen?: () => void;
}) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.28, delay: index * 0.04, ease: [0.16, 1, 0.3, 1] }}
      className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-workspace)] p-5 flex flex-col justify-between gap-3 hover:border-[var(--accent-primary)]/40 transition-colors"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-[var(--text-secondary)]">{label}</span>
        {onOpen ? (
          <button
            type="button"
            onClick={onOpen}
            aria-label={`Open ${label}`}
            className="text-[var(--text-muted)] hover:text-[var(--accent-primary)] transition-colors cursor-pointer"
          >
            <Icon className="w-4 h-4" aria-hidden="true" />
          </button>
        ) : (
          <Icon className="w-4 h-4 text-[var(--accent-primary)]" aria-hidden="true" />
        )}
      </div>

      <div>
        <p className="font-display text-2xl sm:text-[28px] font-bold font-mono-tabular text-[var(--text-primary)] leading-none tracking-tight">
          {value}
        </p>
        <p className="mt-2 text-xs font-medium text-[var(--accent-primary)] font-mono-tabular truncate">
          {delta}
        </p>
      </div>

      <p className="pt-2.5 border-t border-[var(--border-hairline)] text-[11px] text-[var(--text-muted)] truncate">
        {footer}
      </p>
    </motion.div>
  );
}
