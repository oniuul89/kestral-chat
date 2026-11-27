'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Ban,
  Eye,
  EyeOff,
  LayoutDashboard,
  Loader2,
  Search,
  ShieldCheck,
  UserCheck,
  UserPlus,
  Users,
} from 'lucide-react';
import { UserAvatar } from '@/components/ui/UserAvatar';
import {
  computeAdminDashboardMetrics,
  type AdminUserRecord,
} from '@/lib/admin/analytics';
import {
  adminUpdateUserModeration,
  subscribeAdminUsers,
} from '@/lib/firebase/admin';
import type { UserProfile } from '@/types/messaging';

export type AdminPanelTab = 'dashboard' | 'users';

interface AdminPanelViewProps {
  currentUser: UserProfile;
  onNotify: (title: string, tone?: 'info' | 'success' | 'error') => void;
}

function formatCompactDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function formatRelativeTime(iso: string | null | undefined): string {
  if (!iso) return 'Never';
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return 'Never';
  const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (diffSec < 60) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return `${Math.floor(diffSec / 86400)}d ago`;
}

export function AdminPanelView({ currentUser, onNotify }: AdminPanelViewProps) {
  const [activeTab, setActiveTab] = useState<AdminPanelTab>('dashboard');
  const [users, setUsers] = useState<AdminUserRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [streamError, setStreamError] = useState<string | null>(null);

  const [userSearch, setUserSearch] = useState('');
  const [userFilter, setUserFilter] = useState<'all' | 'online' | 'pending' | 'suspended'>('all');
  const [busyUid, setBusyUid] = useState<string | null>(null);

  useEffect(() => {
    const unsub = subscribeAdminUsers(
      (items) => {
        setUsers(items);
        setStreamError(null);
        setLoading(false);
      },
      (err) => {
        setStreamError(err instanceof Error ? err.message : 'Could not load user telemetry.');
        setLoading(false);
      }
    );

    return () => unsub();
  }, []);

  const metrics = useMemo(
    () => computeAdminDashboardMetrics(users, [], []),
    [users]
  );

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    return [...users]
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
      .filter((u) => {
        if (userFilter === 'online' && (!u.isOnline || u.isSuspended)) return false;
        if (userFilter === 'pending' && u.onboardingCompleted) return false;
        if (userFilter === 'suspended' && !u.isSuspended) return false;
        if (!q) return true;
        return (
          u.displayName.toLowerCase().includes(q) ||
          u.username.toLowerCase().includes(q) ||
          u.uid.toLowerCase().includes(q)
        );
      });
  }, [users, userSearch, userFilter]);

  const handleToggleSuspend = async (target: AdminUserRecord) => {
    if (target.uid === currentUser.id) {
      onNotify('You cannot suspend your own active admin account.', 'error');
      return;
    }
    setBusyUid(target.uid);
    try {
      const next = !target.isSuspended;
      await adminUpdateUserModeration(target.uid, { isSuspended: next });
      onNotify(
        next ? `Suspended @${target.username}` : `Restored @${target.username}`,
        next ? 'info' : 'success'
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to update account state', 'error');
    } finally {
      setBusyUid(null);
    }
  };

  const handleToggleDiscoverable = async (target: AdminUserRecord) => {
    setBusyUid(target.uid);
    try {
      const next = !target.discoverableByUsername;
      await adminUpdateUserModeration(target.uid, { discoverableByUsername: next });
      onNotify(
        `@${target.username} is now ${next ? 'discoverable' : 'hidden from search'}`,
        'info'
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to update visibility', 'error');
    } finally {
      setBusyUid(null);
    }
  };

  // SVG Donut calculation for Account Status composition
  const donutRadius = 42;
  const donutCircumference = 2 * Math.PI * donutRadius;
  const totalCount = metrics.totalUsers;
  const activeReadyCount = Math.max(
    0,
    users.filter((u) => u.onboardingCompleted && !u.isSuspended).length
  );
  const readyRatio = totalCount > 0 ? activeReadyCount / totalCount : 0;
  const readyDash = readyRatio * donutCircumference;

  const maxDailySignups = Math.max(1, ...metrics.dailySeries.map((d) => d.newUsers));
  const onlinePct =
    metrics.totalUsers > 0 ? Math.round((metrics.onlineUsers / metrics.totalUsers) * 100) : 0;

  const tabs: {
    id: AdminPanelTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    count?: number;
  }[] = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'users', label: 'Users', icon: Users, count: metrics.totalUsers },
  ];

  return (
    <div className="flex-1 h-full flex flex-col min-w-0 bg-[var(--bg-workspace)] overflow-hidden">
      {/* Header with Dashboard & Users Top Tab Bar */}
      <header className="shrink-0 border-b border-[var(--border-hairline)] bg-[var(--bg-workspace)] px-4 sm:px-8 pt-5">
        <div className="max-w-6xl mx-auto space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-[var(--accent-soft)] text-[var(--accent-primary)] flex items-center justify-center shrink-0">
                  <ShieldCheck className="w-4.5 h-4.5" aria-hidden="true" />
                </div>
                <h1 className="font-display text-xl sm:text-2xl font-bold tracking-tight text-[var(--text-primary)]">
                  Admin Panel
                </h1>
              </div>
              <p className="mt-1 text-xs sm:text-sm text-[var(--text-secondary)]">
                Real-time workspace telemetry and user access management.
              </p>
            </div>

            <div className="flex items-center gap-3 text-xs border border-[var(--border-hairline)] bg-[var(--bg-canvas)] rounded-xl px-4 py-2.5">
              <Activity className="w-4 h-4 text-[var(--status-online)] shrink-0" aria-hidden="true" />
              <div className="leading-tight">
                <p className="font-semibold text-[var(--text-primary)] font-mono-tabular">
                  {metrics.onlineUsers} online · {metrics.totalUsers} accounts
                </p>
                <p className="text-[11px] text-[var(--text-muted)] truncate max-w-[210px]">
                  {currentUser.email}
                </p>
              </div>
            </div>
          </div>

          {/* Two Top Tabs: Dashboard & Users */}
          <div
            role="tablist"
            aria-label="Admin Panel Views"
            className="flex items-center gap-2 -mb-px border-b border-[var(--border-hairline)]"
          >
            {tabs.map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => setActiveTab(tab.id)}
                  className={`inline-flex items-center gap-2 px-4 py-3 text-xs sm:text-sm font-semibold border-b-2 transition-colors whitespace-nowrap ${
                    isActive
                      ? 'border-[var(--accent-primary)] text-[var(--accent-primary)]'
                      : 'border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>{tab.label}</span>
                  {typeof tab.count === 'number' && (
                    <span
                      className={`font-mono-tabular text-[11px] px-1.5 py-0.5 rounded-md ${
                        isActive
                          ? 'bg-[var(--accent-soft)] text-[var(--accent-primary)]'
                          : 'bg-[var(--bg-surface)] text-[var(--text-muted)]'
                      }`}
                    >
                      {tab.count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </header>

      {/* Scrollable Content Region */}
      <div className="flex-1 overflow-y-auto px-4 sm:px-8 py-6 pb-24 md:pb-10">
        <div className="max-w-6xl mx-auto space-y-6">
          {streamError && (
            <div
              role="alert"
              className="rounded-xl border border-[var(--status-danger)]/30 bg-[var(--status-danger)]/10 px-4 py-3 text-xs font-medium text-[var(--status-danger)]"
            >
              {streamError}
            </div>
          )}

          {loading ? (
            <div className="py-20 flex flex-col items-center justify-center gap-3 text-xs text-[var(--text-secondary)]">
              <Loader2 className="w-6 h-6 animate-spin text-[var(--accent-primary)]" />
              <span>Syncing real-time Firestore analytics…</span>
            </div>
          ) : (
            <>
              {/* TAB 1: DASHBOARD */}
              {activeTab === 'dashboard' && (
                <div className="space-y-6" data-testid="admin-dashboard-view">
                  {/* 4 Clean KPI Cards */}
                  <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
                    <KpiCard
                      label="Total Accounts"
                      value={metrics.totalUsers}
                      sublabel={`+${metrics.newUsersLast7d} this week · +${metrics.newUsersLast24h} today`}
                      icon={Users}
                    />
                    <KpiCard
                      label="Online Right Now"
                      value={metrics.onlineUsers}
                      sublabel={`${onlinePct}% of registered users active`}
                      icon={Activity}
                      accentTone="online"
                    />
                    <KpiCard
                      label="Onboarded Profiles"
                      value={metrics.onboardedUsers}
                      sublabel={`${metrics.pendingOnboardingUsers} pending setup`}
                      icon={UserCheck}
                    />
                    <KpiCard
                      label="New Today (24h)"
                      value={metrics.newUsersLast24h}
                      sublabel={`${metrics.suspendedUsers} suspended account${metrics.suspendedUsers === 1 ? '' : 's'}`}
                      icon={UserPlus}
                      accentTone={metrics.suspendedUsers > 0 ? 'warning' : 'default'}
                    />
                  </div>

                  {/* Infographics Grid */}
                  <div className="grid grid-cols-1 lg:grid-cols-[1.45fr_1fr] gap-4 sm:gap-5">
                    {/* 7-Day Registration Chart */}
                    <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-5 sm:p-6 flex flex-col justify-between gap-5">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <h3 className="font-display text-base font-semibold text-[var(--text-primary)]">
                            7-Day Account Registrations
                          </h3>
                          <p className="text-xs text-[var(--text-muted)] mt-0.5">
                            Daily new accounts joined over the past week
                          </p>
                        </div>
                        <div className="text-right">
                          <p className="font-display text-xl font-bold font-mono-tabular text-[var(--text-primary)] leading-none">
                            +{metrics.newUsersLast7d}
                          </p>
                          <p className="text-[11px] text-[var(--text-muted)] mt-1">last 7 days</p>
                        </div>
                      </div>

                      <div className="h-44 pt-4 flex items-end gap-2 sm:gap-3.5 border-b border-[var(--border-hairline)] pb-2.5">
                        {metrics.dailySeries.map((day) => {
                          const heightPct = Math.round((day.newUsers / maxDailySignups) * 100);
                          return (
                            <div
                              key={day.dateKey}
                              className="flex-1 h-full flex flex-col justify-end items-center gap-2"
                            >
                              <span className="text-[11px] font-mono-tabular font-semibold text-[var(--text-secondary)]">
                                {day.newUsers}
                              </span>
                              <div className="w-full max-w-[34px] flex-1 flex items-end">
                                <div
                                  title={`${day.label}: ${day.newUsers} new accounts`}
                                  style={{
                                    height: `${day.newUsers > 0 ? Math.max(12, heightPct) : 5}%`,
                                  }}
                                  className={`w-full rounded-t-lg transition-all ${
                                    day.newUsers > 0
                                      ? 'bg-[var(--accent-primary)]'
                                      : 'bg-[var(--border-hairline)]/65'
                                  }`}
                                />
                              </div>
                              <span className="text-[11px] font-medium text-[var(--text-muted)] whitespace-nowrap">
                                {day.label}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    {/* Account Readiness & Health Donut */}
                    <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-5 sm:p-6 space-y-5">
                      <div>
                        <h3 className="font-display text-base font-semibold text-[var(--text-primary)]">
                          Account Readiness
                        </h3>
                        <p className="text-xs text-[var(--text-muted)] mt-0.5">
                          Profile completion, search visibility, and status
                        </p>
                      </div>

                      <div className="flex items-center gap-5">
                        <div className="relative w-28 h-28 shrink-0 flex items-center justify-center">
                          <svg
                            viewBox="0 0 112 112"
                            className="w-28 h-28 -rotate-90"
                            role="img"
                            aria-label={`${activeReadyCount} ready out of ${totalCount} accounts`}
                          >
                            <circle
                              cx="56"
                              cy="56"
                              r={donutRadius}
                              fill="none"
                              stroke="var(--border-hairline)"
                              strokeWidth="11"
                            />
                            {totalCount > 0 && (
                              <circle
                                cx="56"
                                cy="56"
                                r={donutRadius}
                                fill="none"
                                stroke="var(--accent-primary)"
                                strokeWidth="11"
                                strokeDasharray={`${readyDash} ${donutCircumference}`}
                                strokeLinecap="round"
                              />
                            )}
                          </svg>
                          <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                            <span className="font-display text-lg font-bold font-mono-tabular text-[var(--text-primary)] leading-none">
                              {totalCount > 0 ? `${Math.round(readyRatio * 100)}%` : '0%'}
                            </span>
                            <span className="text-[10px] text-[var(--text-muted)] mt-1">Ready</span>
                          </div>
                        </div>

                        <div className="flex-1 space-y-2.5 text-xs">
                          <div className="flex items-center justify-between">
                            <span className="text-[var(--text-secondary)]">Ready accounts</span>
                            <span className="font-mono-tabular font-semibold text-[var(--text-primary)]">
                              {activeReadyCount}
                            </span>
                          </div>
                          <div className="flex items-center justify-between">
                            <span className="text-[var(--text-secondary)]">Pending setup</span>
                            <span className="font-mono-tabular font-semibold text-[var(--text-primary)]">
                              {metrics.pendingOnboardingUsers}
                            </span>
                          </div>
                          <div className="flex items-center justify-between pt-1.5 border-t border-[var(--border-hairline)]">
                            <span className="text-[var(--text-secondary)]">Suspended</span>
                            <span className="font-mono-tabular font-semibold text-[var(--status-danger)]">
                              {metrics.suspendedUsers}
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="space-y-3 pt-2 border-t border-[var(--border-hairline)]">
                        <MetricBar
                          label="Onboarding completed"
                          value={metrics.onboardedUsers}
                          total={metrics.totalUsers}
                        />
                        <MetricBar
                          label="Discoverable in search"
                          value={metrics.discoverableUsers}
                          total={metrics.totalUsers}
                        />
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 2: USERS */}
              {activeTab === 'users' && (
                <div className="space-y-4" data-testid="admin-users-view">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="relative flex-1 max-w-md">
                      <Search
                        className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                        aria-hidden="true"
                      />
                      <input
                        type="search"
                        value={userSearch}
                        onChange={(e) => setUserSearch(e.target.value)}
                        placeholder="Search display name, @username, or UID…"
                        className="w-full h-10 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] pl-10 pr-3.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-primary)]/35"
                      />
                    </div>

                    <div className="flex items-center gap-1 p-1 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] overflow-x-auto">
                      {(
                        [
                          { id: 'all', label: `All (${users.length})` },
                          { id: 'online', label: `Online (${metrics.onlineUsers})` },
                          { id: 'pending', label: `Pending (${metrics.pendingOnboardingUsers})` },
                          { id: 'suspended', label: `Suspended (${metrics.suspendedUsers})` },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setUserFilter(opt.id)}
                          className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                            userFilter === opt.id
                              ? 'bg-[var(--bg-workspace)] text-[var(--text-primary)] shadow-xs'
                              : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] overflow-hidden">
                    {filteredUsers.length === 0 ? (
                      <div className="p-12 text-center text-xs text-[var(--text-muted)]">
                        No accounts match your current search or filter.
                      </div>
                    ) : (
                      <div className="divide-y divide-[var(--border-hairline)]">
                        {filteredUsers.map((u) => {
                          const isSelf = u.uid === currentUser.id;
                          const isBusy = busyUid === u.uid;
                          return (
                            <div
                              key={u.uid}
                              className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-[var(--bg-surface)]/40 transition-colors"
                            >
                              <div className="flex items-start sm:items-center gap-3.5 min-w-0">
                                <UserAvatar
                                  name={u.displayName}
                                  avatarUrl={u.avatarUrl}
                                  size="md"
                                  isOnline={u.isOnline && !u.isSuspended}
                                />
                                <div className="min-w-0 space-y-1">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <p className="text-sm font-semibold text-[var(--text-primary)] truncate">
                                      {u.displayName}
                                    </p>
                                    <span className="text-xs text-[var(--text-muted)]">
                                      @{u.username}
                                    </span>
                                    {isSelf && (
                                      <span className="text-[11px] font-semibold text-[var(--accent-primary)]">
                                        · Primary Admin
                                      </span>
                                    )}
                                    {u.isSuspended && (
                                      <span className="text-[11px] font-semibold text-[var(--status-danger)]">
                                        · Suspended
                                      </span>
                                    )}
                                  </div>
                                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[var(--text-muted)] font-mono-tabular">
                                    <span>Joined {formatCompactDate(u.createdAt)}</span>
                                    <span>
                                      {u.isOnline && !u.isSuspended
                                        ? 'Online now'
                                        : `Last active ${formatRelativeTime(u.lastSeenAt)}`}
                                    </span>
                                    <span>
                                      {u.onboardingCompleted ? 'Ready' : 'Setup pending'}
                                    </span>
                                    <span className="truncate max-w-[190px]" title={u.uid}>
                                      UID: {u.uid}
                                    </span>
                                  </div>
                                </div>
                              </div>

                              <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => void handleToggleDiscoverable(u)}
                                  title={
                                    u.discoverableByUsername
                                      ? 'Hide from username search'
                                      : 'Make discoverable in search'
                                  }
                                  className="h-9 px-3 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-workspace)] hover:bg-[var(--bg-surface)] text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] inline-flex items-center gap-1.5 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
                                >
                                  {u.discoverableByUsername ? (
                                    <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                                  ) : (
                                    <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
                                  )}
                                  <span>{u.discoverableByUsername ? 'Visible' : 'Hidden'}</span>
                                </button>

                                {!isSelf && (
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => void handleToggleSuspend(u)}
                                    className={`h-9 px-3 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0 ${
                                      u.isSuspended
                                        ? 'border-[var(--status-online)]/30 bg-[var(--status-online)]/10 text-[var(--status-online)] hover:bg-[var(--status-online)]/20'
                                        : 'border-[var(--status-danger)]/30 bg-[var(--status-danger)]/10 text-[var(--status-danger)] hover:bg-[var(--status-danger)]/20'
                                    }`}
                                  >
                                    {isBusy ? (
                                      <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                                    ) : u.isSuspended ? (
                                      <UserCheck className="w-3.5 h-3.5" aria-hidden="true" />
                                    ) : (
                                      <Ban className="w-3.5 h-3.5" aria-hidden="true" />
                                    )}
                                    <span>{u.isSuspended ? 'Restore' : 'Suspend'}</span>
                                  </button>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function KpiCard({
  label,
  value,
  sublabel,
  icon: Icon,
  accentTone = 'default',
}: {
  label: string;
  value: number;
  sublabel: string;
  icon: React.ComponentType<{ className?: string }>;
  accentTone?: 'default' | 'online' | 'warning';
}) {
  const iconColor =
    accentTone === 'online'
      ? 'text-[var(--status-online)]'
      : accentTone === 'warning'
        ? 'text-[var(--status-warning)]'
        : 'text-[var(--accent-primary)]';

  return (
    <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-4 sm:p-5 space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-[var(--text-secondary)]">{label}</span>
        <Icon className={`w-4 h-4 shrink-0 ${iconColor}`} aria-hidden="true" />
      </div>
      <p className="font-display text-2xl sm:text-3xl font-bold font-mono-tabular text-[var(--text-primary)] leading-none">
        {value.toLocaleString()}
      </p>
      <p className="text-[11px] text-[var(--text-muted)] leading-snug">{sublabel}</p>
    </div>
  );
}

function MetricBar({
  label,
  value,
  total,
}: {
  label: string;
  value: number;
  total: number;
}) {
  const pct = total > 0 ? Math.round((value / total) * 100) : 0;
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-xs">
        <span className="text-[var(--text-secondary)]">{label}</span>
        <span className="font-mono-tabular font-semibold text-[var(--text-primary)]">
          {value}/{total} ({pct}%)
        </span>
      </div>
      <div className="h-2 rounded-full bg-[var(--bg-surface)] overflow-hidden">
        <div
          style={{ width: `${pct}%` }}
          className="h-full rounded-full transition-all bg-[var(--accent-primary)]"
        />
      </div>
    </div>
  );
}
