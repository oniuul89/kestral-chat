import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeRetentionWindow,
  computeStorageQuotaStatus,
  DAY_MS,
  DEFAULT_STORAGE_QUOTA_BYTES,
  formatCountdownShort,
  isTimestampOlderThanCutoff,
  sanitizeRetentionPolicyInput,
} from './retention';

test('sanitizeRetentionPolicyInput enforces valid 10-day cycle and keepRecentDays < cycleDays invariant', () => {
  const defaults = sanitizeRetentionPolicyInput({});
  assert.equal(defaults.enabled, true);
  assert.equal(defaults.cycleDays, 10);
  assert.equal(defaults.keepRecentDays, 3);
  assert.equal(defaults.quotaBytes, DEFAULT_STORAGE_QUOTA_BYTES);

  // keepRecentDays cannot equal or exceed cycleDays
  const clamped = sanitizeRetentionPolicyInput({
    enabled: true,
    cycleDays: 5,
    keepRecentDays: 8,
    quotaBytes: 50,
  });
  assert.equal(clamped.cycleDays, 5);
  assert.equal(clamped.keepRecentDays, 4);
  assert.equal(clamped.quotaBytes, 100 * 1024 * 1024);
});

test('computeStorageQuotaStatus computes used, remaining, percentage, and health accurately', () => {
  const healthy = computeStorageQuotaStatus(10 * 1024 * 1024, DEFAULT_STORAGE_QUOTA_BYTES);
  assert.equal(healthy.health, 'healthy');
  assert.equal(healthy.remainingBytes, DEFAULT_STORAGE_QUOTA_BYTES - 10 * 1024 * 1024);
  assert.ok(healthy.usedPct > 0.9 && healthy.usedPct < 1.1);

  const warning = computeStorageQuotaStatus(
    Math.round(DEFAULT_STORAGE_QUOTA_BYTES * 0.72),
    DEFAULT_STORAGE_QUOTA_BYTES
  );
  assert.equal(warning.health, 'warning');

  const critical = computeStorageQuotaStatus(
    Math.round(DEFAULT_STORAGE_QUOTA_BYTES * 0.9),
    DEFAULT_STORAGE_QUOTA_BYTES
  );
  assert.equal(critical.health, 'critical');
  assert.equal(critical.usedPct, 90);
  assert.equal(critical.remainingPct, 10);
});

test('computeRetentionWindow preserves last 3 days and triggers pruning every 10 days', () => {
  const nowMs = Date.parse('2026-11-28T12:00:00.000Z');
  const tenDaysAgoIso = new Date(nowMs - 10 * DAY_MS).toISOString();
  const dueWindow = computeRetentionWindow(
    {
      enabled: true,
      cycleDays: 10,
      keepRecentDays: 3,
      lastRunAt: tenDaysAgoIso,
      nextRunAt: new Date(nowMs - 1000).toISOString(),
    },
    nowMs
  );

  assert.equal(dueWindow.pruneSpanDays, 7);
  assert.equal(dueWindow.keepRecentDays, 3);
  assert.equal(dueWindow.isDue, true);
  assert.equal(dueWindow.countdownLabel, 'Due now');

  // Verify exact 3-day preservation cutoff:
  // 2.5 days old -> preserved (NOT eligible for pruning)
  assert.equal(
    isTimestampOlderThanCutoff(nowMs - 2.5 * DAY_MS, dueWindow.cutoffMs),
    false
  );
  // 3.1 days old (in the older 7-day window) -> eligible for pruning
  assert.equal(
    isTimestampOlderThanCutoff(nowMs - 3.1 * DAY_MS, dueWindow.cutoffMs),
    true
  );
  // Invalid/missing timestamp -> never pruned accidentally
  assert.equal(isTimestampOlderThanCutoff(null, dueWindow.cutoffMs), false);
  assert.equal(isTimestampOlderThanCutoff('invalid-date', dueWindow.cutoffMs), false);

  // Emergency safeguard triggers early when >= 85% storage used and prunable data exists
  const emergencyWindow = computeRetentionWindow(
    {
      enabled: true,
      cycleDays: 10,
      keepRecentDays: 3,
      lastRunAt: new Date(nowMs - 2 * DAY_MS).toISOString(),
      nextRunAt: new Date(nowMs + 8 * DAY_MS).toISOString(),
    },
    nowMs,
    { usedPct: 88, prunableBytes: 500_000 }
  );
  assert.equal(emergencyWindow.isEmergencyDue, true);
  assert.equal(emergencyWindow.isDue, true);

  // Paused policy never triggers automatically
  const pausedWindow = computeRetentionWindow(
    {
      enabled: false,
      cycleDays: 10,
      keepRecentDays: 3,
      lastRunAt: tenDaysAgoIso,
      nextRunAt: new Date(nowMs - 1000).toISOString(),
    },
    nowMs
  );
  assert.equal(pausedWindow.isDue, false);
  assert.equal(pausedWindow.countdownLabel, 'Paused');
  assert.equal(formatCountdownShort(3 * DAY_MS + 5 * 60 * 60 * 1000), '3d 5h');
});
