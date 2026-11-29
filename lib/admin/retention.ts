export const DAY_MS = 24 * 60 * 60 * 1000;
export const DEFAULT_STORAGE_QUOTA_BYTES = 1024 * 1024 * 1024; // 1.00 GB (Firebase Spark free tier)
export const MIN_STORAGE_QUOTA_BYTES = 100 * 1024 * 1024; // 100 MB
export const MAX_STORAGE_QUOTA_BYTES = 100 * 1024 * 1024 * 1024; // 100 GB

export const DEFAULT_RETENTION_CYCLE_DAYS = 10;
export const DEFAULT_RETENTION_KEEP_DAYS = 3;

export interface AdminRetentionPolicy {
  enabled: boolean;
  cycleDays: number;
  keepRecentDays: number;
  quotaBytes: number;
  lastRunAt: string | null;
  nextRunAt: string | null;
  lastDeletedMessages: number;
  lastDeletedAttachments: number;
  lastFreedBytes: number;
  totalRuns: number;
  totalFreedBytes: number;
  updatedBy: string;
  updatedAt: string | null;
}

export const DEFAULT_RETENTION_POLICY: AdminRetentionPolicy = {
  enabled: true,
  cycleDays: DEFAULT_RETENTION_CYCLE_DAYS,
  keepRecentDays: DEFAULT_RETENTION_KEEP_DAYS,
  quotaBytes: DEFAULT_STORAGE_QUOTA_BYTES,
  lastRunAt: null,
  nextRunAt: null,
  lastDeletedMessages: 0,
  lastDeletedAttachments: 0,
  lastFreedBytes: 0,
  totalRuns: 0,
  totalFreedBytes: 0,
  updatedBy: '',
  updatedAt: null,
};

export interface StorageQuotaStatus {
  quotaBytes: number;
  usedBytes: number;
  remainingBytes: number;
  usedPct: number;
  remainingPct: number;
  health: 'healthy' | 'warning' | 'critical';
  healthLabel: string;
}

export interface RetentionWindowInfo {
  cutoffMs: number;
  cutoffIso: string;
  pruneSpanDays: number;
  keepRecentDays: number;
  cycleDays: number;
  nextRunMs: number;
  nextRunIso: string;
  msUntilNextRun: number;
  cycleProgressPct: number;
  isDue: boolean;
  isEmergencyDue: boolean;
  countdownLabel: string;
}

export interface RetentionCleanupResult {
  deletedMessages: number;
  deletedAttachments: number;
  deletedChunks: number;
  deletedReactions: number;
  deletedCallSignals: number;
  freedBytes: number;
  preservedMessages: number;
  preservedAttachments: number;
  ranAtIso: string;
  nextRunAtIso: string;
}

export function sanitizeRetentionPolicyInput(input: {
  enabled?: boolean;
  cycleDays?: number;
  keepRecentDays?: number;
  quotaBytes?: number;
}): {
  enabled: boolean;
  cycleDays: number;
  keepRecentDays: number;
  quotaBytes: number;
} {
  const rawCycle = Number(input.cycleDays);
  const cycleDays = Number.isFinite(rawCycle)
    ? Math.max(2, Math.min(90, Math.round(rawCycle)))
    : DEFAULT_RETENTION_CYCLE_DAYS;

  const rawKeep = Number(input.keepRecentDays);
  const maxKeep = Math.min(30, cycleDays - 1);
  const keepRecentDays = Number.isFinite(rawKeep)
    ? Math.max(1, Math.min(maxKeep, Math.round(rawKeep)))
    : Math.min(DEFAULT_RETENTION_KEEP_DAYS, maxKeep);

  const rawQuota = Number(input.quotaBytes);
  const quotaBytes = Number.isFinite(rawQuota)
    ? Math.max(MIN_STORAGE_QUOTA_BYTES, Math.min(MAX_STORAGE_QUOTA_BYTES, Math.round(rawQuota)))
    : DEFAULT_STORAGE_QUOTA_BYTES;

  return {
    enabled: input.enabled !== false,
    cycleDays,
    keepRecentDays,
    quotaBytes,
  };
}

export function computeStorageQuotaStatus(
  usedBytes: number,
  quotaBytes: number = DEFAULT_STORAGE_QUOTA_BYTES
): StorageQuotaStatus {
  const safeQuota =
    Number.isFinite(quotaBytes) && quotaBytes >= MIN_STORAGE_QUOTA_BYTES
      ? quotaBytes
      : DEFAULT_STORAGE_QUOTA_BYTES;
  const safeUsed = Number.isFinite(usedBytes) && usedBytes > 0 ? usedBytes : 0;
  const remainingBytes = Math.max(0, safeQuota - safeUsed);
  const rawPct = (safeUsed / safeQuota) * 100;
  const usedPct = Math.min(100, Math.round(rawPct * 100) / 100);
  const remainingPct = Math.max(0, Math.round((100 - usedPct) * 100) / 100);

  let health: StorageQuotaStatus['health'] = 'healthy';
  let healthLabel = 'Healthy headroom';
  if (usedPct >= 85) {
    health = 'critical';
    healthLabel = 'High usage — cleanup recommended';
  } else if (usedPct >= 65) {
    health = 'warning';
    healthLabel = 'Moderate usage';
  }

  return {
    quotaBytes: safeQuota,
    usedBytes: safeUsed,
    remainingBytes,
    usedPct,
    remainingPct,
    health,
    healthLabel,
  };
}

export function formatCountdownShort(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return 'Due now';
  const totalMinutes = Math.ceil(ms / 60_000);
  const days = Math.floor(totalMinutes / (60 * 24));
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
  const mins = totalMinutes % 60;
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${mins}m`;
  return `${Math.max(1, mins)}m`;
}

export function isTimestampOlderThanCutoff(
  isoOrMs: string | number | null | undefined,
  cutoffMs: number
): boolean {
  if (isoOrMs == null) return false;
  const ms = typeof isoOrMs === 'number' ? isoOrMs : Date.parse(isoOrMs);
  if (!Number.isFinite(ms) || ms <= 0) return false;
  return ms < cutoffMs;
}

export function computeRetentionWindow(
  policy: Pick<
    AdminRetentionPolicy,
    'enabled' | 'cycleDays' | 'keepRecentDays' | 'lastRunAt' | 'nextRunAt'
  >,
  nowMs: number = Date.now(),
  options?: {
    usedPct?: number;
    prunableBytes?: number;
  }
): RetentionWindowInfo {
  const sanitized = sanitizeRetentionPolicyInput({
    enabled: policy.enabled,
    cycleDays: policy.cycleDays,
    keepRecentDays: policy.keepRecentDays,
  });

  const cycleMs = sanitized.cycleDays * DAY_MS;
  const cutoffMs = nowMs - sanitized.keepRecentDays * DAY_MS;
  const pruneSpanDays = Math.max(1, sanitized.cycleDays - sanitized.keepRecentDays);

  const parsedNext = policy.nextRunAt ? Date.parse(policy.nextRunAt) : Number.NaN;
  const parsedLast = policy.lastRunAt ? Date.parse(policy.lastRunAt) : Number.NaN;

  let nextRunMs: number;
  if (Number.isFinite(parsedNext) && parsedNext > 0) {
    nextRunMs = parsedNext;
  } else if (Number.isFinite(parsedLast) && parsedLast > 0) {
    nextRunMs = parsedLast + cycleMs;
  } else {
    nextRunMs = nowMs + cycleMs;
  }

  const msUntilNextRun = Math.max(0, nextRunMs - nowMs);
  const elapsedMs = Math.max(0, cycleMs - msUntilNextRun);
  const cycleProgressPct = Math.min(100, Math.max(0, Math.round((elapsedMs / cycleMs) * 100)));

  const usedPct = options?.usedPct ?? 0;
  const prunableBytes = options?.prunableBytes ?? 0;
  const isEmergencyDue = sanitized.enabled && usedPct >= 85 && prunableBytes > 0;
  const isCycleDue =
    sanitized.enabled &&
    Number.isFinite(parsedNext) &&
    parsedNext > 0 &&
    nowMs >= parsedNext;
  const isDue = isCycleDue || isEmergencyDue;

  const countdownLabel = !sanitized.enabled
    ? 'Paused'
    : isDue
      ? 'Due now'
      : formatCountdownShort(msUntilNextRun);

  return {
    cutoffMs,
    cutoffIso: new Date(cutoffMs).toISOString(),
    pruneSpanDays,
    keepRecentDays: sanitized.keepRecentDays,
    cycleDays: sanitized.cycleDays,
    nextRunMs,
    nextRunIso: new Date(nextRunMs).toISOString(),
    msUntilNextRun,
    cycleProgressPct,
    isDue,
    isEmergencyDue,
    countdownLabel,
  };
}
