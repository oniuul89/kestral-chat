'use client';

import React, { useState } from 'react';
import {
  CheckCircle2,
  Flag,
  Loader2,
  Megaphone,
  Save,
  Trash2,
} from 'lucide-react';
import type {
  AdminPlatformConfig,
  AdminReportRecord,
  AdminReportStatus,
} from '@/lib/admin/analytics';
import {
  adminDeleteReport,
  adminSavePlatformConfig,
  adminUpdateReportStatus,
} from '@/lib/firebase/admin';

interface AdminControlsSectionProps {
  reports: AdminReportRecord[];
  platformConfig: AdminPlatformConfig;
  currentAdminUid: string;
  onNotify: (title: string, tone?: 'info' | 'success' | 'error') => void;
}

function formatDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function AdminControlsSection({
  reports,
  platformConfig,
  currentAdminUid,
  onNotify,
}: AdminControlsSectionProps) {
  const [banner, setBanner] = useState(platformConfig.announcementBanner);
  const [tone, setTone] = useState<'info' | 'warning'>(platformConfig.announcementTone);
  const [allowNewRegistrations, setAllowNewRegistrations] = useState(
    platformConfig.allowNewRegistrations
  );
  const [allowGroupCreation, setAllowGroupCreation] = useState(
    platformConfig.allowGroupCreation
  );
  const [savingConfig, setSavingConfig] = useState(false);
  const [busyReportId, setBusyReportId] = useState<string | null>(null);

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingConfig(true);
    try {
      await adminSavePlatformConfig(currentAdminUid, {
        announcementBanner: banner,
        announcementTone: tone,
        allowNewRegistrations,
        allowGroupCreation,
      });
      onNotify('Platform configuration saved', 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to save settings', 'error');
    } finally {
      setSavingConfig(false);
    }
  };

  const handleReportStatus = async (reportId: string, status: AdminReportStatus) => {
    setBusyReportId(reportId);
    try {
      await adminUpdateReportStatus(reportId, currentAdminUid, status);
      onNotify(`Report marked as ${status}`, 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not update report', 'error');
    } finally {
      setBusyReportId(null);
    }
  };

  const handleDeleteReport = async (reportId: string) => {
    setBusyReportId(reportId);
    try {
      await adminDeleteReport(reportId);
      onNotify('Report deleted', 'info');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not delete report', 'error');
    } finally {
      setBusyReportId(null);
    }
  };

  return (
    <div className="space-y-6" data-testid="admin-controls-section">
      {/* Platform Settings Form */}
      <form
        onSubmit={handleSaveConfig}
        className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-workspace)] p-5 sm:p-6 space-y-5"
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="font-display text-base font-semibold text-[var(--text-primary)] flex items-center gap-2">
              <Megaphone className="w-4 h-4 text-[var(--accent-primary)]" aria-hidden="true" />
              <span>Workspace Controls & Broadcast Banner</span>
            </h2>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              Changes propagate live to all connected Kestrel chat sessions.
            </p>
          </div>
          <button
            type="submit"
            disabled={savingConfig}
            className="h-9 px-4 rounded-lg bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors disabled:opacity-60 whitespace-nowrap shrink-0"
          >
            {savingConfig ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Save className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            <span>Save controls</span>
          </button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-[1fr_200px] gap-4">
          <div className="space-y-1.5">
            <label
              htmlFor="platform-banner"
              className="block text-xs font-semibold text-[var(--text-secondary)]"
            >
              Global Announcement Banner
            </label>
            <input
              id="platform-banner"
              type="text"
              maxLength={240}
              value={banner}
              onChange={(e) => setBanner(e.target.value)}
              placeholder="Leave blank to hide banner across Kestrel…"
              className="w-full h-10 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-primary)]/35"
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="platform-tone"
              className="block text-xs font-semibold text-[var(--text-secondary)]"
            >
              Banner Tone
            </label>
            <select
              id="platform-tone"
              value={tone}
              onChange={(e) => setTone(e.target.value === 'warning' ? 'warning' : 'info')}
              className="w-full h-10 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 text-sm text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-primary)]/35"
            >
              <option value="info">Information</option>
              <option value="warning">Warning / Maintenance</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-[var(--border-hairline)]">
          <label className="flex items-start justify-between gap-3 cursor-pointer py-1">
            <div>
              <p className="text-sm font-medium text-[var(--text-primary)]">
                Allow group creation
              </p>
              <p className="text-xs text-[var(--text-muted)]">
                Permit members to create new multi-user group spaces.
              </p>
            </div>
            <input
              type="checkbox"
              checked={allowGroupCreation}
              onChange={(e) => setAllowGroupCreation(e.target.checked)}
              className="mt-1 h-4 w-4 accent-[var(--accent-primary)]"
            />
          </label>

          <label className="flex items-start justify-between gap-3 cursor-pointer py-1">
            <div>
              <p className="text-sm font-medium text-[var(--text-primary)]">
                Allow new registrations
              </p>
              <p className="text-xs text-[var(--text-muted)]">
                Keep sign-ups open for new Kestrel accounts.
              </p>
            </div>
            <input
              type="checkbox"
              checked={allowNewRegistrations}
              onChange={(e) => setAllowNewRegistrations(e.target.checked)}
              className="mt-1 h-4 w-4 accent-[var(--accent-primary)]"
            />
          </label>
        </div>
      </form>

      {/* Moderation Reports Queue */}
      <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-workspace)] overflow-hidden">
        <div className="px-5 py-4 border-b border-[var(--border-hairline)] flex items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-sm font-semibold text-[var(--text-primary)] flex items-center gap-2">
              <Flag className="w-4 h-4 text-[var(--status-warning)]" aria-hidden="true" />
              <span>Abuse & Safety Reports</span>
            </h2>
            <p className="text-xs text-[var(--text-muted)]">
              User-submitted moderation reports sorted newest first
            </p>
          </div>
          <span className="text-xs font-mono-tabular text-[var(--text-secondary)]">
            {reports.length} total
          </span>
        </div>

        {reports.length === 0 ? (
          <div className="p-10 text-center space-y-1.5">
            <p className="text-sm font-semibold text-[var(--text-primary)]">Queue clear</p>
            <p className="text-xs text-[var(--text-muted)]">
              No abuse reports have been submitted by users.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-[var(--border-hairline)]">
            {reports.map((r) => {
              const isBusy = busyReportId === r.id;
              return (
                <div
                  key={r.id}
                  className="p-4 sm:px-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-[var(--bg-canvas)]/70 transition-colors"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-x-2 text-xs">
                      <span className="font-semibold capitalize text-[var(--text-primary)]">
                        {r.reason.replace('_', ' ')}
                      </span>
                      <span className="text-[var(--text-muted)]">·</span>
                      <span
                        className={`font-semibold capitalize ${
                          r.status === 'open'
                            ? 'text-[var(--status-danger)]'
                            : r.status === 'resolved'
                              ? 'text-[var(--status-online)]'
                              : 'text-[var(--text-secondary)]'
                        }`}
                      >
                        {r.status}
                      </span>
                      <span className="text-[var(--text-muted)] font-mono-tabular">
                        · {formatDate(r.createdAt)}
                      </span>
                    </div>
                    <p className="text-xs text-[var(--text-secondary)] break-words">
                      {r.details || 'No additional details provided.'}
                    </p>
                    <p className="text-[11px] font-mono-tabular text-[var(--text-muted)] truncate">
                      Reported UID: {r.reportedUserId || '—'} · Reporter: {r.reporterId}
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0 self-end sm:self-center">
                    {r.status !== 'resolved' && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleReportStatus(r.id, 'resolved')}
                        className="h-8 px-2.5 rounded-lg border border-[var(--status-online)]/30 bg-[var(--status-online)]/10 hover:bg-[var(--status-online)]/20 text-xs font-semibold text-[var(--status-online)] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                      >
                        {isBusy ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                        ) : (
                          <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                        )}
                        <span>Resolve</span>
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleDeleteReport(r.id)}
                      aria-label="Delete report"
                      className="h-8 px-2.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-surface)] text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--status-danger)] inline-flex items-center gap-1 whitespace-nowrap shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Delete</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
