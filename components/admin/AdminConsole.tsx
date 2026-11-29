'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  HardDrive,
  LayoutDashboard,
  Loader2,
  LogOut,
  Menu,
  MessagesSquare,
  Moon,
  RefreshCw,
  SlidersHorizontal,
  Sun,
  Users,
  X,
} from 'lucide-react';
import { KestrelLogo } from '@/components/brand/KestrelLogo';
import { useTheme } from '@/components/providers/ThemeProvider';
import { useToast } from '@/components/providers/ToastProvider';
import { AdminOverviewSection } from './AdminOverviewSection';
import { AdminUsersSection } from './AdminUsersSection';
import { AdminGroupsSection } from './AdminGroupsSection';
import { AdminStorageSection } from './AdminStorageSection';
import { AdminControlsSection } from './AdminControlsSection';
import {
  computeAdminDashboardMetrics,
  formatStorageBytes,
  type AdminConversationRecord,
  type AdminConversationTelemetry,
  type AdminPlatformConfig,
  type AdminReportRecord,
  type AdminUserRecord,
} from '@/lib/admin/analytics';
import {
  DEFAULT_PLATFORM_CONFIG,
  fetchAdminConversationTelemetry,
  fetchAdminUserEmails,
  subscribeAdminConversations,
  subscribeAdminReports,
  subscribeAdminUsers,
  subscribePlatformConfig,
} from '@/lib/firebase/admin';

export type AdminSectionId = 'overview' | 'users' | 'groups' | 'storage' | 'controls';

interface AdminConsoleProps {
  adminUid: string;
  adminEmail: string;
  onSignOut: () => Promise<void>;
  signingOut: boolean;
}

const SECTION_META: Record<AdminSectionId, { title: string; subtitle: string }> = {
  overview: {
    title: 'Overview',
    subtitle: 'Live platform growth, messaging throughput, and storage usage.',
  },
  users: {
    title: 'Users',
    subtitle: 'Search accounts, inspect status, suspend abusive users, or remove accounts.',
  },
  groups: {
    title: 'Groups',
    subtitle: 'Monitor active group chat spaces, member rosters, and message volume.',
  },
  storage: {
    title: 'Storage & Data',
    subtitle: 'Estimated Firestore storage breakdown across media, avatars, and messages.',
  },
  controls: {
    title: 'Moderation & Controls',
    subtitle: 'Global workspace banner, registration controls, and safety reports.',
  },
};

export function AdminConsole({
  adminUid,
  adminEmail,
  onSignOut,
  signingOut,
}: AdminConsoleProps) {
  const { resolvedTheme, toggleTheme } = useTheme();
  const { pushToast } = useToast();

  const [activeSection, setActiveSection] = useState<AdminSectionId>('overview');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const [rawUsers, setRawUsers] = useState<AdminUserRecord[]>([]);
  const [userEmailsByUid, setUserEmailsByUid] = useState<Record<string, string>>({});
  const [conversations, setConversations] = useState<AdminConversationRecord[]>([]);
  const [reports, setReports] = useState<AdminReportRecord[]>([]);
  const [platformConfig, setPlatformConfig] = useState<AdminPlatformConfig>(
    DEFAULT_PLATFORM_CONFIG
  );
  const [telemetryByConv, setTelemetryByConv] = useState<
    Record<string, AdminConversationTelemetry>
  >({});

  const [usersLoaded, setUsersLoaded] = useState(false);
  const [convsLoaded, setConvsLoaded] = useState(false);
  const [deepSyncing, setDeepSyncing] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [streamError, setStreamError] = useState<string | null>(null);

  const usersRef = useRef<AdminUserRecord[]>([]);
  const convsRef = useRef<AdminConversationRecord[]>([]);
  const syncSeqRef = useRef(0);

  useEffect(() => {
    usersRef.current = rawUsers;
  }, [rawUsers]);

  useEffect(() => {
    convsRef.current = conversations;
  }, [conversations]);

  const runDeepTelemetrySync = useCallback(
    async (nextUsers: AdminUserRecord[], nextConvs: AdminConversationRecord[]) => {
      const seq = ++syncSeqRef.current;
      setDeepSyncing(true);
      try {
        const [emails, convTel] = await Promise.all([
          fetchAdminUserEmails(nextUsers.map((u) => u.uid)),
          fetchAdminConversationTelemetry(nextConvs.map((c) => c.id)),
        ]);
        if (syncSeqRef.current !== seq) return;
        setUserEmailsByUid(emails);
        setTelemetryByConv(convTel);
        setLastSyncedAt(
          new Date().toLocaleTimeString('en-US', {
            hour: '2-digit',
            minute: '2-digit',
          })
        );
      } finally {
        if (syncSeqRef.current === seq) {
          setDeepSyncing(false);
        }
      }
    },
    []
  );

  // Real-time Firestore subscriptions for core collections
  useEffect(() => {
    const unsubUsers = subscribeAdminUsers(
      (items) => {
        setRawUsers(items);
        setUsersLoaded(true);
        setStreamError(null);
      },
      (err) => {
        setStreamError(err instanceof Error ? err.message : 'Could not load users collection.');
        setUsersLoaded(true);
      }
    );

    const unsubConvs = subscribeAdminConversations(
      (items) => {
        setConversations(items);
        setConvsLoaded(true);
      },
      (err) => {
        setStreamError(
          err instanceof Error ? err.message : 'Could not load conversations collection.'
        );
        setConvsLoaded(true);
      }
    );

    const unsubReports = subscribeAdminReports(
      (items) => setReports(items),
      () => undefined
    );

    const unsubConfig = subscribePlatformConfig((cfg) => setPlatformConfig(cfg));

    return () => {
      unsubUsers();
      unsubConvs();
      unsubReports();
      unsubConfig();
    };
  }, []);

  // Stable keys so deep telemetry refreshes cleanly when accounts or threads are added/removed
  const userIdsKey = useMemo(
    () =>
      rawUsers
        .map((u) => u.uid)
        .sort()
        .join(','),
    [rawUsers]
  );

  const convIdsKey = useMemo(
    () =>
      conversations
        .map((c) => `${c.id}:${c.lastMessageId}`)
        .sort()
        .join(','),
    [conversations]
  );

  useEffect(() => {
    if (!usersLoaded || !convsLoaded) return;
    const timer = setTimeout(() => {
      void runDeepTelemetrySync(usersRef.current, convsRef.current);
    }, 120);
    return () => clearTimeout(timer);
  }, [usersLoaded, convsLoaded, userIdsKey, convIdsKey, runDeepTelemetrySync]);

  const enrichedUsers = useMemo<AdminUserRecord[]>(
    () =>
      rawUsers.map((u) => ({
        ...u,
        email: userEmailsByUid[u.uid] ?? u.email ?? null,
      })),
    [rawUsers, userEmailsByUid]
  );

  const metrics = useMemo(
    () => computeAdminDashboardMetrics(enrichedUsers, conversations, reports, telemetryByConv),
    [enrichedUsers, conversations, reports, telemetryByConv]
  );

  const initialLoading = !usersLoaded || !convsLoaded;

  const navItems: {
    id: AdminSectionId;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    meta?: string;
  }[] = [
    { id: 'overview', label: 'Overview', icon: LayoutDashboard },
    {
      id: 'users',
      label: 'Users',
      icon: Users,
      meta: metrics.totalUsers.toLocaleString(),
    },
    {
      id: 'groups',
      label: 'Groups',
      icon: MessagesSquare,
      meta: metrics.groupConversations.toLocaleString(),
    },
    {
      id: 'storage',
      label: 'Storage & Data',
      icon: HardDrive,
      meta: formatStorageBytes(metrics.storageSummary.totalBytes),
    },
    {
      id: 'controls',
      label: 'Moderation & Controls',
      icon: SlidersHorizontal,
      meta: metrics.openReports > 0 ? String(metrics.openReports) : undefined,
    },
  ];

  const handleSelectSection = (id: AdminSectionId) => {
    setActiveSection(id);
    setMobileNavOpen(false);
  };

  const handleManualRefresh = () => {
    void runDeepTelemetrySync(usersRef.current, convsRef.current);
  };

  const handleNotify = useCallback(
    (title: string, tone: 'info' | 'success' | 'error' = 'info') => {
      pushToast({ title, tone });
    },
    [pushToast]
  );

  const sidebarContent = (
    <div className="flex flex-col justify-between h-full py-5 px-3 select-none">
      <div className="space-y-6">
        <div className="px-2.5 flex items-center justify-between gap-2">
          <div>
            <KestrelLogo size={28} showWordmark />
            <p className="mt-1 text-[11px] font-medium text-[var(--text-muted)]">
              Admin Console
            </p>
          </div>
          <button
            type="button"
            onClick={() => setMobileNavOpen(false)}
            aria-label="Close navigation menu"
            className="lg:hidden p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)]"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <nav aria-label="Admin Console Navigation" className="space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelectSection(item.id)}
                aria-current={isActive ? 'page' : undefined}
                className={`w-full h-10 px-3 rounded-lg flex items-center justify-between gap-2 text-[13px] transition-colors whitespace-nowrap ${
                  isActive
                    ? 'bg-[var(--accent-soft)] text-[var(--accent-primary)] font-semibold'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)] font-medium'
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span className="truncate">{item.label}</span>
                </span>
                {item.meta && (
                  <span className="text-[11px] font-mono-tabular text-[var(--text-muted)] shrink-0">
                    {item.meta}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>

      <div className="pt-4 border-t border-[var(--border-hairline)] space-y-2 px-1">
        <div className="px-2 py-1.5">
          <p className="text-[11px] font-medium text-[var(--text-muted)]">Signed in as</p>
          <p className="text-xs font-semibold text-[var(--text-primary)] truncate" title={adminEmail}>
            {adminEmail}
          </p>
        </div>

        <Link
          href="/"
          className="w-full h-9 px-2.5 rounded-lg text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)] flex items-center gap-2 transition-colors"
        >
          <ArrowLeft className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>Open Kestrel Chat</span>
        </Link>

        <button
          type="button"
          disabled={signingOut}
          onClick={() => void onSignOut()}
          className="w-full h-9 px-2.5 rounded-lg text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] hover:text-[var(--status-danger)] flex items-center gap-2 transition-colors disabled:opacity-50"
        >
          {signingOut ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" aria-hidden="true" />
          ) : (
            <LogOut className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          )}
          <span>{signingOut ? 'Signing out…' : 'Sign out'}</span>
        </button>
      </div>
    </div>
  );

  return (
    <div
      className="h-dvh w-full flex overflow-hidden bg-[var(--bg-canvas)] text-[var(--text-primary)]"
      data-testid="admin-console-shell"
    >
      {/* Desktop Left Sidebar (256px) */}
      <aside className="hidden lg:flex w-[256px] shrink-0 border-r border-[var(--border-hairline)] bg-[var(--bg-workspace)] flex-col">
        {sidebarContent}
      </aside>

      {/* Mobile Navigation Drawer */}
      {mobileNavOpen && (
        <div className="lg:hidden fixed inset-0 z-50 flex">
          <div
            className="fixed inset-0 bg-black/45"
            onClick={() => setMobileNavOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-[264px] max-w-[82vw] h-full bg-[var(--bg-workspace)] border-r border-[var(--border-hairline)]">
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 min-h-0">
        {/* Top Breadcrumb Bar */}
        <header className="h-16 shrink-0 border-b border-[var(--border-hairline)] bg-[var(--bg-workspace)] px-4 sm:px-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden h-9 w-9 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] flex items-center justify-center text-[var(--text-secondary)] shrink-0"
            >
              <Menu className="w-4 h-4" aria-hidden="true" />
            </button>

            <div className="flex items-center gap-2 text-xs sm:text-sm min-w-0">
              <span className="text-[var(--text-muted)] hidden sm:inline">Kestrel Admin</span>
              <span className="text-[var(--border-hairline)] hidden sm:inline">/</span>
              <span className="font-semibold text-[var(--text-primary)] truncate">
                {SECTION_META[activeSection].title}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {lastSyncedAt && (
              <span className="hidden md:inline text-[11px] font-mono-tabular text-[var(--text-muted)] mr-1 whitespace-nowrap">
                Synced {lastSyncedAt}
              </span>
            )}

            <button
              type="button"
              disabled={deepSyncing}
              onClick={handleManualRefresh}
              className="h-9 px-3 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-surface)] text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] inline-flex items-center gap-1.5 transition-colors disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${deepSyncing ? 'animate-spin text-[var(--accent-primary)]' : ''}`}
                aria-hidden="true"
              />
              <span className="hidden sm:inline">{deepSyncing ? 'Syncing…' : 'Refresh'}</span>
            </button>

            <button
              type="button"
              onClick={toggleTheme}
              aria-label={`Switch to ${resolvedTheme === 'dark' ? 'light' : 'dark'} mode`}
              className="h-9 w-9 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] flex items-center justify-center transition-colors shrink-0"
            >
              {resolvedTheme === 'dark' ? (
                <Sun className="w-4 h-4" aria-hidden="true" />
              ) : (
                <Moon className="w-4 h-4" aria-hidden="true" />
              )}
            </button>
          </div>
        </header>

        {/* Scrollable Section Viewport */}
        <main className="flex-1 overflow-y-auto px-4 sm:px-8 py-6 sm:py-8">
          <div className="max-w-6xl mx-auto space-y-6">
            <div className="space-y-1">
              <h1 className="font-display text-2xl font-bold tracking-tight text-[var(--text-primary)]">
                {SECTION_META[activeSection].title}
              </h1>
              <p className="text-xs sm:text-sm text-[var(--text-secondary)]">
                {SECTION_META[activeSection].subtitle}
              </p>
            </div>

            {streamError && (
              <div
                role="alert"
                className="rounded-xl border border-[var(--status-danger)]/30 bg-[var(--status-danger)]/10 px-4 py-3 text-xs font-medium text-[var(--status-danger)]"
              >
                {streamError}
              </div>
            )}

            {initialLoading ? (
              <div className="py-20 flex flex-col items-center justify-center gap-3 text-xs text-[var(--text-secondary)]">
                <Loader2 className="w-6 h-6 animate-spin text-[var(--accent-primary)]" />
                <span>Loading Kestrel Firestore metrics…</span>
              </div>
            ) : (
              <>
                {activeSection === 'overview' && (
                  <AdminOverviewSection
                    metrics={metrics}
                    telemetryByConv={telemetryByConv}
                    deepSyncing={deepSyncing}
                    onNavigate={(sec) => setActiveSection(sec)}
                  />
                )}

                {activeSection === 'users' && (
                  <AdminUsersSection
                    users={enrichedUsers}
                    metrics={metrics}
                    currentAdminUid={adminUid}
                    onNotify={handleNotify}
                    onUserRemoved={(removedUid) => {
                      setUserEmailsByUid((prev) => {
                        const next = { ...prev };
                        delete next[removedUid];
                        return next;
                      });
                    }}
                  />
                )}

                {activeSection === 'groups' && (
                  <AdminGroupsSection
                    conversations={conversations}
                    telemetryByConv={telemetryByConv}
                    onNotify={handleNotify}
                    onGroupDeleted={(removedId) => {
                      setTelemetryByConv((prev) => {
                        const next = { ...prev };
                        delete next[removedId];
                        return next;
                      });
                    }}
                  />
                )}

                {activeSection === 'storage' && <AdminStorageSection metrics={metrics} />}

                {activeSection === 'controls' && (
                  <AdminControlsSection
                    key={`${platformConfig.updatedAt ?? 'init'}`}
                    reports={reports}
                    platformConfig={platformConfig}
                    currentAdminUid={adminUid}
                    onNotify={handleNotify}
                  />
                )}
              </>
            )}
          </div>
        </main>
      </div>
    </div>
  );
}
