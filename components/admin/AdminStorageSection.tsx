'use client';

import React, { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  Database,
  FileArchive,
  HardDrive,
  Image as ImageIcon,
  Loader2,
  MessageSquare,
  Save,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  formatStorageBytes,
  type AdminDashboardMetrics,
} from '@/lib/admin/analytics';
import {
  computeRetentionWindow,
  computeStorageQuotaStatus,
  sanitizeRetentionPolicyInput,
  type AdminRetentionPolicy,
} from '@/lib/admin/retention';

interface AdminStorageSectionProps {
  metrics: AdminDashboardMetrics;
  retentionPolicy: AdminRetentionPolicy;
  nowMs: number;
  cleanupRunning: boolean;
  onSaveRetentionPolicy: (patch: {
    enabled: boolean;
    cycleDays: number;
    keepRecentDays: number;
    quotaBytes: number;
  }) => Promise<void>;
  onRunCleanupNow: () => Promise<void>;
}

const CATEGORY_ICONS = {
  attachments: FileArchive,
  avatars: ImageIcon,
  messages: MessageSquare,
  records: Database,
};

const CATEGORY_COLORS = {
  attachments: 'bg-[var(--accent-primary)]',
  avatars: 'bg-[var(--status-online)]',
  messages: 'bg-violet-500',
  records: 'bg-[var(--status-warning)]',
};

const QUOTA_PRESETS = [
  { label: '1 GB (Free Tier)', bytes: 1024 * 1024 * 1024 },
  { label: '5 GB', bytes: 5 * 1024 * 1024 * 1024 },
  { label: '10 GB', bytes: 10 * 1024 * 1024 * 1024 },
  { label: '25 GB', bytes: 25 * 1024 * 1024 * 1024 },
];

function formatDateTimeShort(iso: string | null): string {
  if (!iso) return 'Not yet run';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function AdminStorageSection({
  metrics,
  retentionPolicy,
  nowMs,
  cleanupRunning,
  onSaveRetentionPolicy,
  onRunCleanupNow,
}: AdminStorageSectionProps) {
  const { storageSummary } = metrics;
  const [confirmCleanup, setConfirmCleanup] = useState(false);

  const quotaStatus = useMemo(
    () => computeStorageQuotaStatus(storageSummary.totalBytes, retentionPolicy.quotaBytes),
    [storageSummary.totalBytes, retentionPolicy.quotaBytes]
  );

  const retentionWindow = useMemo(
    () =>
      computeRetentionWindow(retentionPolicy, nowMs, {
        usedPct: quotaStatus.usedPct,
        prunableBytes: storageSummary.prunableBytes,
      }),
    [retentionPolicy, nowMs, quotaStatus.usedPct, storageSummary.prunableBytes]
  );

  const healthColor =
    quotaStatus.health === 'critical'
      ? 'text-[var(--status-danger)]'
      : quotaStatus.health === 'warning'
        ? 'text-[var(--status-warning)]'
        : 'text-[var(--status-online)]';

  const prunePctOfCycle = Math.round(
    (retentionWindow.pruneSpanDays / retentionWindow.cycleDays) * 100
  );
  const keepPctOfCycle = Math.max(10, 100 - prunePctOfCycle);

  const quotaSegments = useMemo(() => {
    const quota = quotaStatus.quotaBytes;
    const toPct = (bytes: number) =>
      bytes > 0 ? Math.max(0.6, Math.min(100, (bytes / quota) * 100)) : 0;
    return [
      {
        id: 'attachments' as const,
        label: 'Media & Files',
        bytes: storageSummary.attachmentsBytes,
        pct: toPct(storageSummary.attachmentsBytes),
        color: CATEGORY_COLORS.attachments,
      },
      {
        id: 'avatars' as const,
        label: 'Avatars',
        bytes: storageSummary.avatarsBytes,
        pct: toPct(storageSummary.avatarsBytes),
        color: CATEGORY_COLORS.avatars,
      },
      {
        id: 'messages' as const,
        label: 'Messages',
        bytes: storageSummary.messagesBytes,
        pct: toPct(storageSummary.messagesBytes),
        color: CATEGORY_COLORS.messages,
      },
      {
        id: 'records' as const,
        label: 'Records',
        bytes: storageSummary.recordsBytes,
        pct: toPct(storageSummary.recordsBytes),
        color: CATEGORY_COLORS.records,
      },
    ];
  }, [quotaStatus.quotaBytes, storageSummary]);

  const handleConfirmCleanup = async () => {
    setConfirmCleanup(false);
    await onRunCleanupNow();
  };

  return (
    <div className="space-y-6" data-testid="admin-storage-section">
      {/* 1. Storage Capacity & Quota Hero Meter */}
      <motion.section
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
        className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-workspace)] p-5 sm:p-6 space-y-5"
      >
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-5">
          <div className="space-y-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text-secondary)]">
              <HardDrive className="w-4 h-4 text-[var(--accent-primary)]" aria-hidden="true" />
              <span>Firestore Storage Capacity</span>
              <span className="text-[var(--border-hairline)]">·</span>
              <span className={`font-semibold ${healthColor}`}>{quotaStatus.healthLabel}</span>
            </div>

            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <p className="font-display text-3xl sm:text-4xl font-bold font-mono-tabular text-[var(--text-primary)] tracking-tight leading-none">
                {formatStorageBytes(quotaStatus.usedBytes)}
              </p>
              <span className="text-sm sm:text-base font-mono-tabular text-[var(--text-muted)]">
                used of{' '}
                <strong className="font-semibold text-[var(--text-primary)]">
                  {formatStorageBytes(quotaStatus.quotaBytes)}
                </strong>
              </span>
            </div>

            <p className="text-xs text-[var(--text-secondary)]">
              <span className="font-mono-tabular font-semibold text-[var(--text-primary)]">
                {formatStorageBytes(quotaStatus.remainingBytes)}
              </span>{' '}
              remaining free ({quotaStatus.remainingPct.toFixed(1)}% available ·{' '}
              {quotaStatus.usedPct.toFixed(2)}% consumed)
            </p>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 sm:gap-6 border-t lg:border-t-0 lg:border-l border-[var(--border-hairline)] pt-4 lg:pt-0 lg:pl-6 shrink-0">
            <div>
              <p className="text-[11px] font-medium text-[var(--text-muted)]">Used Space</p>
              <p className="font-mono-tabular text-sm sm:text-base font-bold text-[var(--text-primary)] mt-0.5">
                {formatStorageBytes(quotaStatus.usedBytes)}
              </p>
            </div>
            <div>
              <p className="text-[11px] font-medium text-[var(--text-muted)]">Free Space</p>
              <p className="font-mono-tabular text-sm sm:text-base font-bold text-[var(--status-online)] mt-0.5">
                {formatStorageBytes(quotaStatus.remainingBytes)}
              </p>
            </div>
            <div>
              <p className="text-[11px] font-medium text-[var(--text-muted)]">
                Kept (Last {retentionWindow.keepRecentDays}d)
              </p>
              <p className="font-mono-tabular text-sm sm:text-base font-bold text-[var(--text-primary)] mt-0.5">
                {formatStorageBytes(storageSummary.preservedBytes)}
              </p>
            </div>
            <div>
              <p className="text-[11px] font-medium text-[var(--text-muted)]">
                Prunable (&gt;{retentionWindow.keepRecentDays}d)
              </p>
              <p className="font-mono-tabular text-sm sm:text-base font-bold text-[var(--status-warning)] mt-0.5">
                {formatStorageBytes(storageSummary.prunableBytes)}
              </p>
            </div>
          </div>
        </div>

        {/* Multi-Segment Quota Progress Bar */}
        <div className="space-y-2.5">
          <div
            className="h-3 w-full rounded-full bg-[var(--bg-surface)] overflow-hidden flex gap-[1px]"
            role="progressbar"
            aria-label="Storage quota usage"
            aria-valuenow={Math.round(quotaStatus.usedPct)}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            {quotaSegments.map((seg) =>
              seg.pct > 0 ? (
                <motion.div
                  key={seg.id}
                  initial={{ scaleX: 0 }}
                  animate={{ scaleX: 1 }}
                  transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
                  style={{ width: `${seg.pct}%`, transformOrigin: 'left' }}
                  title={`${seg.label}: ${formatStorageBytes(seg.bytes)}`}
                  className={`h-full ${seg.color}`}
                />
              ) : null
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 text-[11px] text-[var(--text-secondary)]">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
              {quotaSegments.map((seg) => (
                <span key={seg.id} className="inline-flex items-center gap-1.5 font-mono-tabular">
                  <span className={`w-2 h-2 rounded-xs ${seg.color}`} aria-hidden="true" />
                  <span>{seg.label}:</span>
                  <strong className="text-[var(--text-primary)] font-semibold">
                    {formatStorageBytes(seg.bytes)}
                  </strong>
                </span>
              ))}
            </div>
            <span className="font-mono-tabular text-[var(--text-muted)]">
              Free headroom: {formatStorageBytes(quotaStatus.remainingBytes)}
            </span>
          </div>
        </div>
      </motion.section>

      {/* 2. Lifetime 10-Day Rolling Auto-Retention Engine */}
      <motion.section
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.32, delay: 0.05, ease: [0.16, 1, 0.3, 1] }}
        className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-workspace)] overflow-hidden"
        data-testid="admin-retention-card"
      >
        <div className="p-5 sm:p-6 border-b border-[var(--border-hairline)] flex flex-col md:flex-row md:items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[var(--accent-primary)] shrink-0" aria-hidden="true" />
              <h2 className="font-display text-base font-semibold text-[var(--text-primary)]">
                Lifetime Rolling Auto-Cleanup ({retentionWindow.cycleDays}-Day Cycle)
              </h2>
            </div>
            <p className="text-xs text-[var(--text-secondary)] max-w-2xl leading-relaxed">
              Every{' '}
              <strong className="text-[var(--text-primary)]">
                {retentionWindow.cycleDays} days
              </strong>
              , messages, photos, voice notes, files, and old call logs older than{' '}
              <strong className="text-[var(--text-primary)]">
                {retentionWindow.keepRecentDays} days
              </strong>{' '}
              (the earlier {retentionWindow.pruneSpanDays}-day span) are automatically deleted. The
              latest{' '}
              <strong className="text-[var(--text-primary)]">
                {retentionWindow.keepRecentDays} days
              </strong>{' '}
              always remain visible so users never notice data rotation and storage never fills up.
            </p>
          </div>

          <div className="flex items-center gap-2 text-xs font-semibold shrink-0">
            {retentionPolicy.enabled ? (
              <span className="inline-flex items-center gap-1.5 text-[var(--status-online)]">
                <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                <span>Auto-Cleanup Active</span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-[var(--status-warning)]">
                <AlertTriangle className="w-4 h-4" aria-hidden="true" />
                <span>Auto-Cleanup Paused</span>
              </span>
            )}
          </div>
        </div>

        {/* Visual Rolling Window Diagram + 4 Live Counters */}
        <div className="p-5 sm:p-6 space-y-6">
          {/* Rolling Window Diagram */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-[var(--text-secondary)]">
                {retentionWindow.cycleDays}-Day Rolling Storage Window
              </span>
              <span className="font-mono-tabular text-[var(--text-muted)]">
                Cutoff: messages before {formatDateTimeShort(retentionWindow.cutoffIso)}
              </span>
            </div>

            <div className="h-11 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] overflow-hidden flex text-xs font-semibold">
              <motion.div
                initial={{ scaleX: 0.2, opacity: 0.6 }}
                animate={{ scaleX: 1, opacity: 1 }}
                transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
                style={{ width: `${prunePctOfCycle}%`, transformOrigin: 'left' }}
                className="h-full bg-[var(--status-warning)]/15 border-r border-[var(--border-hairline)] px-3 flex items-center justify-between gap-2 text-[var(--status-warning)] min-w-0"
              >
                <span className="truncate">
                  Older {retentionWindow.pruneSpanDays}d · Auto-Deleted
                </span>
                <span className="font-mono-tabular shrink-0 hidden sm:inline">
                  {formatStorageBytes(storageSummary.prunableBytes)}
                </span>
              </motion.div>
              <motion.div
                initial={{ scaleX: 0.2, opacity: 0.6 }}
                animate={{ scaleX: 1, opacity: 1 }}
                transition={{ duration: 0.45, delay: 0.08, ease: [0.16, 1, 0.3, 1] }}
                style={{ width: `${keepPctOfCycle}%`, transformOrigin: 'right' }}
                className="h-full bg-[var(--status-online)]/15 px-3 flex items-center justify-between gap-2 text-[var(--status-online)] min-w-0"
              >
                <span className="inline-flex items-center gap-1.5 truncate">
                  <ShieldCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span className="truncate">Last {retentionWindow.keepRecentDays}d · Kept Safe</span>
                </span>
                <span className="font-mono-tabular shrink-0 hidden sm:inline">
                  {formatStorageBytes(storageSummary.preservedBytes)}
                </span>
              </motion.div>
            </div>

            {/* Cycle Progress Bar */}
            <div className="flex items-center justify-between gap-4 text-[11px] text-[var(--text-muted)]">
              <span>
                Cycle progress ({retentionWindow.cycleProgressPct}% elapsed) · Accounts, profiles &
                groups are never deleted
              </span>
              <span className="font-mono-tabular text-[var(--text-secondary)] shrink-0">
                Next run: {retentionWindow.countdownLabel}
              </span>
            </div>
          </div>

          {/* 4 Live Retention Telemetry Cells */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-4 space-y-1">
              <div className="flex items-center justify-between text-[11px] font-medium text-[var(--text-muted)]">
                <span>Next Auto-Cleanup</span>
                <CalendarClock className="w-3.5 h-3.5 text-[var(--accent-primary)]" aria-hidden="true" />
              </div>
              <p className="font-display text-xl font-bold font-mono-tabular text-[var(--text-primary)]">
                {retentionWindow.countdownLabel}
              </p>
              <p className="text-[11px] text-[var(--text-muted)] truncate">
                {retentionPolicy.enabled
                  ? formatDateTimeShort(retentionWindow.nextRunIso)
                  : 'Automatic schedule paused'}
              </p>
            </div>

            <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-4 space-y-1">
              <div className="flex items-center justify-between text-[11px] font-medium text-[var(--text-muted)]">
                <span>Ready to Free (&gt;{retentionWindow.keepRecentDays}d)</span>
                <Trash2 className="w-3.5 h-3.5 text-[var(--status-warning)]" aria-hidden="true" />
              </div>
              <p className="font-display text-xl font-bold font-mono-tabular text-[var(--text-primary)]">
                {formatStorageBytes(storageSummary.prunableBytes)}
              </p>
              <p className="text-[11px] font-mono-tabular text-[var(--text-muted)]">
                {storageSummary.prunableMessageCount.toLocaleString()} msgs ·{' '}
                {storageSummary.prunableAttachmentCount.toLocaleString()} files
              </p>
            </div>

            <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-4 space-y-1">
              <div className="flex items-center justify-between text-[11px] font-medium text-[var(--text-muted)]">
                <span>Protected (Last {retentionWindow.keepRecentDays}d)</span>
                <ShieldCheck className="w-3.5 h-3.5 text-[var(--status-online)]" aria-hidden="true" />
              </div>
              <p className="font-display text-xl font-bold font-mono-tabular text-[var(--text-primary)]">
                {formatStorageBytes(storageSummary.preservedBytes)}
              </p>
              <p className="text-[11px] font-mono-tabular text-[var(--text-muted)]">
                {storageSummary.preservedMessageCount.toLocaleString()} msgs ·{' '}
                {storageSummary.preservedAttachmentCount.toLocaleString()} files
              </p>
            </div>

            <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-4 space-y-1">
              <div className="flex items-center justify-between text-[11px] font-medium text-[var(--text-muted)]">
                <span>Lifetime Freed</span>
                <HardDrive className="w-3.5 h-3.5 text-[var(--accent-primary)]" aria-hidden="true" />
              </div>
              <p className="font-display text-xl font-bold font-mono-tabular text-[var(--text-primary)]">
                {formatStorageBytes(retentionPolicy.totalFreedBytes)}
              </p>
              <p className="text-[11px] text-[var(--text-muted)] truncate">
                {retentionPolicy.totalRuns} run{retentionPolicy.totalRuns === 1 ? '' : 's'} · Last:{' '}
                {formatDateTimeShort(retentionPolicy.lastRunAt)}
              </p>
            </div>
          </div>

          {/* Policy Editor + Manual Cleanup Bar */}
          <div className="grid grid-cols-1 lg:grid-cols-[1.45fr_1fr] gap-4 pt-2 border-t border-[var(--border-hairline)]">
            <RetentionPolicyForm
              key={`${retentionPolicy.updatedAt ?? 'init'}-${retentionPolicy.enabled}-${retentionPolicy.cycleDays}-${retentionPolicy.keepRecentDays}-${retentionPolicy.quotaBytes}`}
              policy={retentionPolicy}
              onSave={onSaveRetentionPolicy}
            />

            {/* Manual Cleanup Action Panel */}
            <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-4 flex flex-col justify-between gap-4">
              <div className="space-y-1.5">
                <p className="text-xs font-semibold text-[var(--text-primary)]">
                  Manual Cleanup Trigger
                </p>
                <p className="text-[11px] text-[var(--text-secondary)] leading-relaxed">
                  Immediately delete messages, images, voice notes, files, and call logs strictly
                  older than{' '}
                  <strong className="text-[var(--text-primary)]">
                    {retentionWindow.keepRecentDays} days
                  </strong>{' '}
                  and reset the {retentionWindow.cycleDays}-day countdown.
                </p>
              </div>

              <AnimatePresence mode="wait">
                {confirmCleanup ? (
                  <motion.div
                    key="confirm"
                    initial={{ opacity: 0, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -4 }}
                    transition={{ duration: 0.16 }}
                    className="rounded-lg border border-[var(--status-warning)]/40 bg-[var(--status-warning)]/10 p-3 space-y-2.5"
                  >
                    <p className="text-[11px] font-medium text-[var(--text-primary)] leading-snug">
                      Remove{' '}
                      <strong className="font-mono-tabular">
                        {storageSummary.prunableMessageCount.toLocaleString()}
                      </strong>{' '}
                      messages and{' '}
                      <strong className="font-mono-tabular">
                        {storageSummary.prunableAttachmentCount.toLocaleString()}
                      </strong>{' '}
                      media/files ({formatStorageBytes(storageSummary.prunableBytes)}) older than{' '}
                      {retentionWindow.keepRecentDays} days? Recent {retentionWindow.keepRecentDays}{' '}
                      days stay intact.
                    </p>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={cleanupRunning}
                        onClick={() => void handleConfirmCleanup()}
                        className="h-8 px-3 rounded-lg bg-[var(--status-warning)] text-white text-xs font-semibold inline-flex items-center gap-1.5 hover:opacity-90 transition-opacity disabled:opacity-60 whitespace-nowrap cursor-pointer"
                      >
                        {cleanupRunning ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                        ) : (
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        )}
                        <span>{cleanupRunning ? 'Cleaning…' : 'Confirm Cleanup'}</span>
                      </button>
                      <button
                        type="button"
                        disabled={cleanupRunning}
                        onClick={() => setConfirmCleanup(false)}
                        className="h-8 px-3 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-workspace)] text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors whitespace-nowrap cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  </motion.div>
                ) : (
                  <motion.div
                    key="idle"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    className="flex flex-wrap items-center justify-between gap-3"
                  >
                    <span className="text-[11px] font-mono-tabular text-[var(--text-muted)]">
                      {storageSummary.prunableBytes > 0
                        ? `${formatStorageBytes(storageSummary.prunableBytes)} eligible now`
                        : 'Nothing older than window'}
                    </span>
                    <button
                      type="button"
                      disabled={cleanupRunning}
                      onClick={() => setConfirmCleanup(true)}
                      className="h-9 px-3.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-workspace)] hover:border-[var(--accent-primary)]/60 hover:text-[var(--accent-primary)] text-xs font-semibold text-[var(--text-primary)] inline-flex items-center gap-1.5 transition-colors disabled:opacity-50 whitespace-nowrap cursor-pointer"
                    >
                      {cleanupRunning ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                      ) : (
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      )}
                      <span>{cleanupRunning ? 'Running cleanup…' : 'Run Cleanup Now'}</span>
                    </button>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>
        </div>
      </motion.section>

      {/* 3. Category Breakdown Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {storageSummary.categories.map((cat, idx) => {
          const Icon = CATEGORY_ICONS[cat.id];
          const barColor = CATEGORY_COLORS[cat.id];
          return (
            <motion.div
              key={cat.id}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.25, delay: 0.06 + idx * 0.04, ease: [0.16, 1, 0.3, 1] }}
              className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-workspace)] p-5 space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[var(--text-secondary)]">
                  {cat.label}
                </span>
                <Icon className="w-4 h-4 text-[var(--accent-primary)] shrink-0" aria-hidden="true" />
              </div>
              <div className="flex items-baseline justify-between gap-2">
                <span className="font-display text-2xl font-bold font-mono-tabular text-[var(--text-primary)] leading-none">
                  {formatStorageBytes(cat.bytes)}
                </span>
                <span className="text-xs font-mono-tabular text-[var(--text-muted)]">
                  {cat.pct}%
                </span>
              </div>
              <div className="h-1.5 rounded-full bg-[var(--bg-surface)] overflow-hidden">
                <motion.div
                  initial={{ scaleX: 0 }}
                  animate={{ scaleX: 1 }}
                  transition={{ duration: 0.45, delay: 0.1 + idx * 0.04, ease: [0.16, 1, 0.3, 1] }}
                  style={{
                    width: `${cat.bytes > 0 ? Math.max(4, cat.pct) : 0}%`,
                    transformOrigin: 'left',
                  }}
                  className={`h-full rounded-full ${barColor}`}
                />
              </div>
              <p className="text-[11px] text-[var(--text-muted)]">{cat.detail}</p>
            </motion.div>
          );
        })}
      </div>

      {/* 4. Largest Conversations Table with Prunable Column */}
      <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-workspace)] overflow-hidden">
        <div className="px-5 py-4 border-b border-[var(--border-hairline)]">
          <h2 className="font-display text-sm font-semibold text-[var(--text-primary)]">
            Largest Conversations by Storage
          </h2>
          <p className="text-xs text-[var(--text-muted)]">
            Top threads ranked by total stored message and attachment volume, with prunable data
            older than {retentionWindow.keepRecentDays} days
          </p>
        </div>

        {storageSummary.topConversations.length === 0 ? (
          <div className="p-10 text-center text-xs text-[var(--text-muted)]">
            No conversation data recorded yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[720px]">
              <thead>
                <tr className="border-b border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  <th className="py-3 px-5">Conversation</th>
                  <th className="py-3 px-4">Type</th>
                  <th className="py-3 px-4 text-right">Members</th>
                  <th className="py-3 px-4 text-right">Messages</th>
                  <th className="py-3 px-4 text-right">Files</th>
                  <th className="py-3 px-4 text-right">
                    Older (&gt;{retentionWindow.keepRecentDays}d)
                  </th>
                  <th className="py-3 px-5 text-right">Total Size</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-hairline)] text-sm">
                {storageSummary.topConversations.map((item) => (
                  <tr key={item.id} className="hover:bg-[var(--bg-canvas)]/70 transition-colors">
                    <td className="py-3 px-5 font-medium text-[var(--text-primary)] truncate max-w-[260px]">
                      {item.title}
                    </td>
                    <td className="py-3 px-4 text-xs capitalize text-[var(--text-secondary)]">
                      {item.type}
                    </td>
                    <td className="py-3 px-4 text-right text-xs font-mono-tabular text-[var(--text-secondary)]">
                      {item.memberCount.toLocaleString()}
                    </td>
                    <td className="py-3 px-4 text-right text-xs font-mono-tabular text-[var(--text-secondary)]">
                      {item.messageCount.toLocaleString()}
                    </td>
                    <td className="py-3 px-4 text-right text-xs font-mono-tabular text-[var(--text-secondary)]">
                      {item.attachmentCount.toLocaleString()}
                    </td>
                    <td className="py-3 px-4 text-right text-xs font-mono-tabular text-[var(--status-warning)]">
                      {item.prunableBytes > 0 ? formatStorageBytes(item.prunableBytes) : '—'}
                    </td>
                    <td className="py-3 px-5 text-right text-xs font-mono-tabular font-semibold text-[var(--text-primary)]">
                      {formatStorageBytes(item.totalBytes)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

function RetentionPolicyForm({
  policy,
  onSave,
}: {
  policy: AdminRetentionPolicy;
  onSave: (patch: {
    enabled: boolean;
    cycleDays: number;
    keepRecentDays: number;
    quotaBytes: number;
  }) => Promise<void>;
}) {
  const [enabled, setEnabled] = useState(policy.enabled);
  const [cycleDays, setCycleDays] = useState(policy.cycleDays);
  const [keepRecentDays, setKeepRecentDays] = useState(policy.keepRecentDays);
  const [quotaBytes, setQuotaBytes] = useState(policy.quotaBytes);
  const [saving, setSaving] = useState(false);

  const sanitizedPreview = sanitizeRetentionPolicyInput({
    enabled,
    cycleDays,
    keepRecentDays,
    quotaBytes,
  });

  const isDirty =
    sanitizedPreview.enabled !== policy.enabled ||
    sanitizedPreview.cycleDays !== policy.cycleDays ||
    sanitizedPreview.keepRecentDays !== policy.keepRecentDays ||
    sanitizedPreview.quotaBytes !== policy.quotaBytes;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onSave(sanitizedPreview);
    } finally {
      setSaving(false);
    }
  };

  return (
    <form
      onSubmit={(e) => void handleSubmit(e)}
      className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-4 space-y-4"
    >
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="text-xs font-semibold text-[var(--text-primary)]">
            Schedule & Quota Settings
          </p>
          <p className="text-[11px] text-[var(--text-muted)]">
            Deletes older {sanitizedPreview.cycleDays - sanitizedPreview.keepRecentDays} days every{' '}
            {sanitizedPreview.cycleDays} days · Keeps latest {sanitizedPreview.keepRecentDays} days
          </p>
        </div>

        <label className="inline-flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)] cursor-pointer select-none">
          <input
            type="checkbox"
            checked={enabled}
            onChange={(e) => setEnabled(e.target.checked)}
            className="w-4 h-4 rounded accent-[var(--accent-primary)] cursor-pointer"
          />
          <span>Auto-cleanup</span>
        </label>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <label className="space-y-1 block">
          <span className="text-[11px] font-medium text-[var(--text-secondary)]">
            Cycle (Days)
          </span>
          <input
            type="number"
            min={2}
            max={90}
            value={cycleDays}
            onChange={(e) => {
              const nextCycle = Number(e.target.value) || 10;
              setCycleDays(nextCycle);
              if (keepRecentDays >= nextCycle) {
                setKeepRecentDays(Math.max(1, nextCycle - 1));
              }
            }}
            className="w-full h-9 px-3 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-workspace)] text-xs font-mono-tabular text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)]"
          />
        </label>

        <label className="space-y-1 block">
          <span className="text-[11px] font-medium text-[var(--text-secondary)]">
            Keep Recent (Days)
          </span>
          <input
            type="number"
            min={1}
            max={Math.min(30, Math.max(1, cycleDays - 1))}
            value={keepRecentDays}
            onChange={(e) => setKeepRecentDays(Number(e.target.value) || 3)}
            className="w-full h-9 px-3 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-workspace)] text-xs font-mono-tabular text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)]"
          />
        </label>

        <label className="space-y-1 block">
          <span className="text-[11px] font-medium text-[var(--text-secondary)]">
            Storage Quota
          </span>
          <select
            value={quotaBytes}
            onChange={(e) => setQuotaBytes(Number(e.target.value))}
            className="w-full h-9 px-2.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-workspace)] text-xs font-mono-tabular text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)]"
          >
            {QUOTA_PRESETS.map((preset) => (
              <option key={preset.bytes} value={preset.bytes}>
                {preset.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="flex items-center justify-end">
        <button
          type="submit"
          disabled={saving || !isDirty}
          className="h-9 px-4 rounded-lg bg-[var(--accent-primary)] hover:bg-[var(--accent-hover)] text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors disabled:opacity-45 whitespace-nowrap cursor-pointer"
        >
          {saving ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
          ) : (
            <Save className="w-3.5 h-3.5" aria-hidden="true" />
          )}
          <span>{saving ? 'Saving…' : 'Save Policy'}</span>
        </button>
      </div>
    </form>
  );
}
