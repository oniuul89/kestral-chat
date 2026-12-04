'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowLeft,
  HardDrive,
  LayoutDashboard,
  Loader2,
  LogOut,
  MessagesSquare,
  Moon,
  RefreshCw,
  SlidersHorizontal,
  Sun,
  Users,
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
  computeRetentionWindow,
  computeStorageQuotaStatus,
  DEFAULT_RETENTION_POLICY,
  type AdminRetentionPolicy,
} from '@/lib/admin/retention';
import {
  adminSaveRetentionPolicy,
  DEFAULT_PLATFORM_CONFIG,
  fetchAdminConversationTelemetry,
  fetchAdminUserEmails,
  runAdminRetentionCleanup,
  subscribeAdminConversations,
  subscribeAdminReports,
  subscribeAdminUsers,
  subscribePlatformConfig,
  subscribeRetentionPolicy,
} from '@/lib/firebase/admin';
import {
  isUserEffectivelyOnline,
  readCachedAdminTelemetry,
  writeCachedAdminTelemetry,
} from '@/lib/firebase/read-optimization';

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
    subtitle: 'Live platform growth, messaging throughput, and storage headroom.',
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
    subtitle: 'Quota usage, remaining space, and automated 10-day rolling cleanup.',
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

  const [rawUsers, setRawUsers] = useState<AdminUserRecord[]>([]);
  const [userEmailsByUid, setUserEmailsByUid] = useState<Record<string, string>>({});
  const [conversations, setConversations] = useState<AdminConversationRecord[]>([]);
  const [reports, setReports] = useState<AdminReportRecord[]>([]);
  const [platformConfig, setPlatformConfig] = useState<AdminPlatformConfig>(
    DEFAULT_PLATFORM_CONFIG
  );
  const [retentionPolicy, setRetentionPolicy] = useState<AdminRetentionPolicy>(
    DEFAULT_RETENTION_POLICY
  );
  const [retentionDocExists, setRetentionDocExists] = useState<boolean | null>(null);
  const [telemetryByConv, setTelemetryByConv] = useState<
    Record<string, AdminConversationTelemetry>
  >({});

  const [usersLoaded, setUsersLoaded] = useState(false);
  const [convsLoaded, setConvsLoaded] = useState(false);
  const [retentionLoaded, setRetentionLoaded] = useState(false);
  const [deepSyncing, setDeepSyncing] = useState(false);
  const [cleanupRunning, setCleanupRunning] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [streamError, setStreamError] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  const usersRef = useRef<AdminUserRecord[]>([]);
  const convsRef = useRef<AdminConversationRecord[]>([]);
  const retentionRef = useRef<AdminRetentionPolicy>(DEFAULT_RETENTION_POLICY);
  const syncSeqRef = useRef(0);
  const initializedRetentionRef = useRef(false);
  const autoCleanupRanRef = useRef(false);
  const initialDeepSyncDoneRef = useRef(false);

  useEffect(() => {
    usersRef.current = rawUsers;
  }, [rawUsers]);

  useEffect(() => {
    convsRef.current = conversations;
  }, [conversations]);

  useEffect(() => {
    retentionRef.current = retentionPolicy;
  }, [retentionPolicy]);

  // Tick wall-clock time every 60s for accurate countdown display without impure render calls
  useEffect(() => {
    const interval = setInterval(() => {
      setNowMs(Date.now());
    }, 60_000);
    return () => clearInterval(interval);
  }, []);

  const runDeepTelemetrySync = useCallback(
    async (
      nextUsers: AdminUserRecord[],
      nextConvs: AdminConversationRecord[],
      keepRecentDays: number
    ) => {
      const seq = ++syncSeqRef.current;
      setDeepSyncing(true);
      try {
        const syncTime = Date.now();
        const [emails, convTel] = await Promise.all([
          fetchAdminUserEmails(nextUsers.map((u) => u.uid)),
          fetchAdminConversationTelemetry(
            nextConvs.map((c) => c.id),
            syncTime,
            keepRecentDays
          ),
        ]);
        if (syncSeqRef.current !== seq) return;
        setUserEmailsByUid(emails);
        setTelemetryByConv(convTel);
        setNowMs(syncTime);
        setLastSyncedAt(
          new Date(syncTime).toLocaleTimeString('en-US', {
            hour: '2-digit',
            minute: '2-digit',
          })
        );
        if (typeof window !== 'undefined') {
          writeCachedAdminTelemetry({
            storage: window.sessionStorage,
            payload: {
              syncedAtMs: syncTime,
              keepRecentDays,
              userEmailsByUid: emails,
              telemetryByConv: convTel,
            },
          });
        }
      } finally {
        if (syncSeqRef.current === seq) {
          setDeepSyncing(false);
        }
      }
    },
    []
  );

  // Real-time Firestore subscriptions for core collections & policies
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

    const unsubRetention = subscribeRetentionPolicy((policy, exists) => {
      setRetentionPolicy(policy);
      setRetentionDocExists(exists);
      setRetentionLoaded(true);
    });

    return () => {
      unsubUsers();
      unsubConvs();
      unsubReports();
      unsubConfig();
      unsubRetention();
    };
  }, []);

  // Bootstrap default 10-day / keep-3-day retention schedule once if not yet stored in Firestore
  useEffect(() => {
    if (!retentionLoaded || retentionDocExists !== false || initializedRetentionRef.current) {
      return;
    }
    initializedRetentionRef.current = true;
    void adminSaveRetentionPolicy(adminUid, DEFAULT_RETENTION_POLICY, DEFAULT_RETENTION_POLICY).catch(
      () => {
        // Non-fatal; admin can still save manually
      }
    );
  }, [retentionLoaded, retentionDocExists, adminUid]);

  // Hydrate cached deep telemetry (15-min TTL) or run a single initial scan.
  // Never re-scan every conversation's messages/attachments on every incoming chat message;
  // admins can click Refresh whenever they want a fresh deep storage scan.
  useEffect(() => {
    if (!usersLoaded || !convsLoaded || !retentionLoaded) return;
    if (initialDeepSyncDoneRef.current) return;
    initialDeepSyncDoneRef.current = true;

    const cached =
      typeof window !== 'undefined'
        ? readCachedAdminTelemetry<AdminConversationTelemetry>({
            storage: window.sessionStorage,
            keepRecentDays: retentionRef.current.keepRecentDays,
          })
        : null;

    if (cached) {
      setUserEmailsByUid(cached.userEmailsByUid);
      setTelemetryByConv(cached.telemetryByConv);
      setLastSyncedAt(
        new Date(cached.syncedAtMs).toLocaleTimeString('en-US', {
          hour: '2-digit',
          minute: '2-digit',
        })
      );
      return;
    }

    const timer = setTimeout(() => {
      void runDeepTelemetrySync(
        usersRef.current,
        convsRef.current,
        retentionRef.current.keepRecentDays
      );
    }, 150);
    return () => clearTimeout(timer);
  }, [usersLoaded, convsLoaded, retentionLoaded, runDeepTelemetrySync]);

  const enrichedUsers = useMemo<AdminUserRecord[]>(
    () =>
      rawUsers.map((u) => ({
        ...u,
        email: userEmailsByUid[u.uid] ?? u.email ?? null,
        isOnline: isUserEffectivelyOnline({
          isOnline: u.isOnline,
          lastSeenAt: u.lastSeenAt,
          nowMs,
        }),
      })),
    [rawUsers, userEmailsByUid, nowMs]
  );

  const metrics = useMemo(
    () =>
      computeAdminDashboardMetrics(
        enrichedUsers,
        conversations,
        reports,
        telemetryByConv,
        nowMs
      ),
    [enrichedUsers, conversations, reports, telemetryByConv, nowMs]
  );

  const quotaStatus = useMemo(
    () => computeStorageQuotaStatus(metrics.storageSummary.totalBytes, retentionPolicy.quotaBytes),
    [metrics.storageSummary.totalBytes, retentionPolicy.quotaBytes]
  );

  const retentionWindow = useMemo(
    () =>
      computeRetentionWindow(retentionPolicy, nowMs, {
        usedPct: quotaStatus.usedPct,
        prunableBytes: metrics.storageSummary.prunableBytes,
      }),
    [retentionPolicy, nowMs, quotaStatus.usedPct, metrics.storageSummary.prunableBytes]
  );

  const handleNotify = useCallback(
    (title: string, tone: 'info' | 'success' | 'error' = 'info') => {
      pushToast({ title, tone });
    },
    [pushToast]
  );

  const handleSaveRetentionPolicy = useCallback(
    async (patch: {
      enabled: boolean;
      cycleDays: number;
      keepRecentDays: number;
      quotaBytes: number;
    }) => {
      await adminSaveRetentionPolicy(adminUid, patch, retentionRef.current);
      handleNotify(
        `Retention policy saved (${patch.cycleDays}-day cycle · keeps latest ${patch.keepRecentDays} days).`,
        'success'
      );
    },
    [adminUid, handleNotify]
  );

  const handleRunRetentionCleanup = useCallback(
    async (options?: { automatic?: boolean }) => {
      if (cleanupRunning) return;
      setCleanupRunning(true);
      try {
        const result = await runAdminRetentionCleanup({
          adminUid,
          conversationIds: convsRef.current.map((c) => c.id),
          policy: retentionRef.current,
        });
        await runDeepTelemetrySync(
          usersRef.current,
          convsRef.current,
          retentionRef.current.keepRecentDays
        );
        const totalRemoved = result.deletedMessages + result.deletedAttachments;
        if (totalRemoved > 0) {
          handleNotify(
            `${options?.automatic ? 'Auto-cleanup' : 'Cleanup'} freed ${formatStorageBytes(result.freedBytes)} (${result.deletedMessages} msgs, ${result.deletedAttachments} files). Recent ${retentionRef.current.keepRecentDays} days kept safe.`,
            'success'
          );
        } else {
          handleNotify(
            `${options?.automatic ? 'Scheduled check' : 'Cleanup'} complete — no data older than ${retentionRef.current.keepRecentDays} days found.`,
            'info'
          );
        }
      } catch (err) {
        handleNotify(
          err instanceof Error ? err.message : 'Could not run storage cleanup.',
          'error'
        );
      } finally {
        setCleanupRunning(false);
      }
    },
    [adminUid, cleanupRunning, handleNotify, runDeepTelemetrySync]
  );

  // Automatically run rolling cleanup when the 10-day cycle matures (or emergency >=85% threshold)
  useEffect(() => {
    if (
      !usersLoaded ||
      !convsLoaded ||
      !retentionLoaded ||
      deepSyncing ||
      cleanupRunning ||
      autoCleanupRanRef.current ||
      !retentionWindow.isDue
    ) {
      return;
    }
    autoCleanupRanRef.current = true;
    const timer = setTimeout(() => {
      void handleRunRetentionCleanup({ automatic: true });
    }, 350);
    return () => clearTimeout(timer);
  }, [
    usersLoaded,
    convsLoaded,
    retentionLoaded,
    deepSyncing,
    cleanupRunning,
    retentionWindow.isDue,
    handleRunRetentionCleanup,
  ]);

  const initialLoading = !usersLoaded || !convsLoaded;

  const navItems: {
    id: AdminSectionId;
    label: string;
    shortLabel: string;
    icon: React.ComponentType<{ className?: string }>;
    meta?: string;
  }[] = [
    { id: 'overview', label: 'Overview', shortLabel: 'Overview', icon: LayoutDashboard },
    {
      id: 'users',
      label: 'Users',
      shortLabel: 'Users',
      icon: Users,
      meta: metrics.totalUsers.toLocaleString(),
    },
    {
      id: 'groups',
      label: 'Groups',
      shortLabel: 'Groups',
      icon: MessagesSquare,
      meta: metrics.groupConversations.toLocaleString(),
    },
    {
      id: 'storage',
      label: 'Storage & Data',
      shortLabel: 'Storage',
      icon: HardDrive,
      meta: `${Math.round(quotaStatus.usedPct)}%`,
    },
    {
      id: 'controls',
      label: 'Moderation',
      shortLabel: 'Controls',
      icon: SlidersHorizontal,
      meta: metrics.openReports > 0 ? String(metrics.openReports) : undefined,
    },
  ];

  const handleManualRefresh = () => {
    void runDeepTelemetrySync(
      usersRef.current,
      convsRef.current,
      retentionRef.current.keepRecentDays
    );
  };

  return (
    <div
      className="min-h-dvh w-full flex flex-col bg-[var(--bg-canvas)] text-[var(--text-primary)]"
      data-testid="admin-console-shell"
    >
      {/* Sticky Top Navigation Bar */}
      <header className="sticky top-0 z-30 border-b border-[var(--border-hairline)] bg-[var(--bg-workspace)]/90 backdrop-blur-md">
        <div className="max-w-7xl mx-auto h-16 px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-3">
          {/* Zone 1: Brand & Admin Identity */}
          <div className="flex items-center gap-3 min-w-0 shrink-0">
            <KestrelLogo size={26} showWordmark />
            <span
              className="hidden sm:inline-block h-4 w-px bg-[var(--border-hairline)]"
              aria-hidden="true"
            />
            <span className="hidden sm:inline text-xs font-semibold tracking-tight text-[var(--text-secondary)] whitespace-nowrap">
              Admin Console
            </span>
          </div>

          {/* Zone 2: Primary Topbar Navigation (Desktop) */}
          <nav
            aria-label="Admin Console Navigation"
            className="hidden lg:flex items-center gap-0.5 p-1 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/90"
            data-testid="admin-topbar-nav"
          >
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeSection === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveSection(item.id)}
                  aria-current={isActive ? 'page' : undefined}
                  className={`relative h-9 px-3.5 rounded-lg inline-flex items-center gap-2 text-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    isActive
                      ? 'text-[var(--text-primary)] font-semibold'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] font-medium'
                  }`}
                >
                  {isActive && (
                    <motion.span
                      layoutId="admin-topbar-active"
                      transition={{ type: 'spring', stiffness: 460, damping: 36 }}
                      className="absolute inset-0 rounded-lg bg-[var(--bg-workspace)] border border-[var(--border-hairline)] shadow-2xs"
                    />
                  )}
                  <span className="relative z-10 inline-flex items-center gap-2">
                    <Icon
                      className={`w-3.5 h-3.5 shrink-0 ${
                        isActive ? 'text-[var(--accent-primary)]' : ''
                      }`}
                      aria-hidden="true"
                    />
                    <span>{item.label}</span>
                    {item.meta && (
                      <span className="text-[11px] font-mono-tabular text-[var(--text-muted)]">
                        {item.meta}
                      </span>
                    )}
                  </span>
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Quick Actions */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              disabled={deepSyncing}
              onClick={handleManualRefresh}
              title={lastSyncedAt ? `Last synced ${lastSyncedAt}` : 'Refresh metrics'}
              className="h-9 px-2.5 sm:px-3 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-surface)] text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] inline-flex items-center gap-1.5 transition-colors disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${
                  deepSyncing ? 'animate-spin text-[var(--accent-primary)]' : ''
                }`}
                aria-hidden="true"
              />
              <span className="hidden xl:inline">{deepSyncing ? 'Syncing…' : 'Refresh'}</span>
            </button>

            <button
              type="button"
              onClick={toggleTheme}
              aria-label={`Switch to ${resolvedTheme === 'dark' ? 'light' : 'dark'} mode`}
              className="h-9 w-9 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] flex items-center justify-center transition-colors shrink-0 cursor-pointer"
            >
              {resolvedTheme === 'dark' ? (
                <Sun className="w-4 h-4" aria-hidden="true" />
              ) : (
                <Moon className="w-4 h-4" aria-hidden="true" />
              )}
            </button>

            <Link
              href="/"
              className="h-9 px-2.5 sm:px-3 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-surface)] text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span className="hidden sm:inline">Chat</span>
            </Link>

            <button
              type="button"
              disabled={signingOut}
              onClick={() => void onSignOut()}
              title={`Signed in as ${adminEmail}`}
              className="h-9 px-2.5 sm:px-3 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] hover:bg-[var(--status-danger)]/10 hover:border-[var(--status-danger)]/35 text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--status-danger)] inline-flex items-center gap-1.5 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {signingOut ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" aria-hidden="true" />
              ) : (
                <LogOut className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              )}
              <span className="hidden md:inline">{signingOut ? 'Signing out…' : 'Sign out'}</span>
            </button>
          </div>
        </div>

        {/* Compact Mobile / Tablet Horizontal Navigation Strip */}
        <nav
          aria-label="Admin Console Mobile Navigation"
          className="lg:hidden border-t border-[var(--border-hairline)] bg-[var(--bg-workspace)] px-3 py-1.5 overflow-x-auto"
        >
          <div className="flex items-center gap-1 min-w-max">
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeSection === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveSection(item.id)}
                  aria-current={isActive ? 'page' : undefined}
                  className={`relative h-8 px-3 rounded-lg inline-flex items-center gap-1.5 text-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    isActive
                      ? 'text-[var(--accent-primary)] font-semibold'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] font-medium'
                  }`}
                >
                  {isActive && (
                    <motion.span
                      layoutId="admin-topbar-mobile-active"
                      transition={{ type: 'spring', stiffness: 460, damping: 36 }}
                      className="absolute inset-0 rounded-lg bg-[var(--accent-soft)]"
                    />
                  )}
                  <span className="relative z-10 inline-flex items-center gap-1.5">
                    <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>{item.shortLabel}</span>
                    {item.meta && (
                      <span className="text-[10px] font-mono-tabular opacity-80">{item.meta}</span>
                    )}
                  </span>
                </button>
              );
            })}
          </div>
        </nav>
      </header>

      {/* Main Content Workspace */}
      <main className="flex-1 w-full px-4 sm:px-6 lg:px-8 py-6 sm:py-8">
        <div className="max-w-7xl mx-auto space-y-6">
          {/* Section Heading Bar */}
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 pb-1 border-b border-[var(--border-hairline)]/70">
            <div className="space-y-1 pb-3">
              <h1 className="font-display text-2xl sm:text-[28px] font-bold tracking-tight text-[var(--text-primary)] leading-tight">
                {SECTION_META[activeSection].title}
              </h1>
              <p className="text-xs sm:text-sm text-[var(--text-secondary)]">
                {SECTION_META[activeSection].subtitle}
              </p>
            </div>

            <div className="pb-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[var(--text-muted)] font-mono-tabular">
              <span>{adminEmail}</span>
              {lastSyncedAt && <span>Synced {lastSyncedAt}</span>}
            </div>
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
            <div className="py-24 flex flex-col items-center justify-center gap-3 text-xs text-[var(--text-secondary)]">
              <Loader2 className="w-6 h-6 animate-spin text-[var(--accent-primary)]" />
              <span>Loading Kestrel Firestore metrics…</span>
            </div>
          ) : (
            <AnimatePresence mode="wait">
              <motion.div
                key={activeSection}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
              >
                {activeSection === 'overview' && (
                  <AdminOverviewSection
                    metrics={metrics}
                    telemetryByConv={telemetryByConv}
                    deepSyncing={deepSyncing}
                    retentionPolicy={retentionPolicy}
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
                      void runDeepTelemetrySync(
                        usersRef.current.filter((u) => u.uid !== removedUid),
                        convsRef.current,
                        retentionRef.current.keepRecentDays
                      );
                    }}
                    onDataPurged={() => {
                      void runDeepTelemetrySync(
                        usersRef.current,
                        convsRef.current,
                        retentionRef.current.keepRecentDays
                      );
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

                {activeSection === 'storage' && (
                  <AdminStorageSection
                    metrics={metrics}
                    retentionPolicy={retentionPolicy}
                    nowMs={nowMs}
                    cleanupRunning={cleanupRunning}
                    onSaveRetentionPolicy={handleSaveRetentionPolicy}
                    onRunCleanupNow={() => handleRunRetentionCleanup({ automatic: false })}
                  />
                )}

                {activeSection === 'controls' && (
                  <AdminControlsSection
                    key={`${platformConfig.updatedAt ?? 'init'}`}
                    reports={reports}
                    platformConfig={platformConfig}
                    currentAdminUid={adminUid}
                    onNotify={handleNotify}
                  />
                )}
              </motion.div>
            </AnimatePresence>
          )}
        </div>
      </main>
    </div>
  );
}
