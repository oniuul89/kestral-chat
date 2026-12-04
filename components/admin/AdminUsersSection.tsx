'use client';

import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  Eraser,
  Eye,
  EyeOff,
  Loader2,
  Search,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import { UserAvatar } from '@/components/ui/UserAvatar';
import {
  filterAdminUsers,
  type AdminDashboardMetrics,
  type AdminUserRecord,
} from '@/lib/admin/analytics';
import {
  adminPurgeOrphanedUserData,
  adminRemoveUser,
  adminUpdateUserModeration,
} from '@/lib/firebase/admin';

interface AdminUsersSectionProps {
  users: AdminUserRecord[];
  metrics: AdminDashboardMetrics;
  currentAdminUid: string;
  onNotify: (title: string, tone?: 'info' | 'success' | 'error') => void;
  onUserRemoved: (uid: string) => void;
  onDataPurged?: () => void;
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

function formatRelative(iso: string | null | undefined): string {
  if (!iso) return 'Never';
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return 'Never';
  const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (diffSec < 60) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return `${Math.floor(diffSec / 86400)}d ago`;
}

export function AdminUsersSection({
  users,
  metrics,
  currentAdminUid,
  onNotify,
  onUserRemoved,
  onDataPurged,
}: AdminUsersSectionProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'online' | 'pending' | 'suspended'>('all');
  const [busyUid, setBusyUid] = useState<string | null>(null);
  const [confirmRemoveUser, setConfirmRemoveUser] = useState<AdminUserRecord | null>(null);
  const [removing, setRemoving] = useState(false);
  const [purgingOrphans, setPurgingOrphans] = useState(false);

  const filteredUsers = useMemo(
    () => filterAdminUsers(users, searchQuery, statusFilter),
    [users, searchQuery, statusFilter]
  );

  const handleToggleSuspend = async (target: AdminUserRecord) => {
    if (target.uid === currentAdminUid) {
      onNotify('You cannot suspend your own administrator account.', 'error');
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

  const handleConfirmRemove = async () => {
    if (!confirmRemoveUser) return;
    setRemoving(true);
    try {
      await adminRemoveUser(confirmRemoveUser.uid, currentAdminUid);
      onUserRemoved(confirmRemoveUser.uid);
      onNotify(
        `Deleted @${confirmRemoveUser.username} and erased all their chats, messages, and contacts`,
        'success'
      );
      setConfirmRemoveUser(null);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not remove user account', 'error');
    } finally {
      setRemoving(false);
    }
  };

  const handlePurgeOrphanedData = async () => {
    if (purgingOrphans) return;
    setPurgingOrphans(true);
    try {
      const summary = await adminPurgeOrphanedUserData();
      const totalRemoved =
        summary.deletedDirectChats +
        summary.deletedMessages +
        summary.deletedAttachments +
        summary.deletedContacts +
        summary.deletedOrphanIndexes +
        summary.updatedGroups;

      if (totalRemoved === 0) {
        onNotify('Already clean — no leftover deleted-user chats or messages found.', 'info');
      } else {
        const parts: string[] = [];
        if (summary.deletedDirectChats > 0) {
          parts.push(
            `${summary.deletedDirectChats} direct chat${summary.deletedDirectChats === 1 ? '' : 's'}`
          );
        }
        if (summary.deletedMessages > 0) {
          parts.push(
            `${summary.deletedMessages} message${summary.deletedMessages === 1 ? '' : 's'}`
          );
        }
        if (summary.deletedContacts > 0) {
          parts.push(
            `${summary.deletedContacts} contact${summary.deletedContacts === 1 ? '' : 's'}`
          );
        }
        if (summary.deletedOrphanIndexes > 0) {
          parts.push(
            `${summary.deletedOrphanIndexes} sidebar entr${summary.deletedOrphanIndexes === 1 ? 'y' : 'ies'}`
          );
        }
        if (summary.updatedGroups > 0) {
          parts.push(
            `${summary.updatedGroups} group${summary.updatedGroups === 1 ? '' : 's'} cleaned`
          );
        }
        if (parts.length === 0) {
          parts.push(`${totalRemoved} leftover record${totalRemoved === 1 ? '' : 's'}`);
        }
        onNotify(`Cleaned deleted-user data: removed ${parts.join(', ')}.`, 'success');
      }
      onDataPurged?.();
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Could not clean leftover deleted-user data',
        'error'
      );
    } finally {
      setPurgingOrphans(false);
    }
  };

  return (
    <div className="space-y-4" data-testid="admin-users-section">
      {/* Toolbar: Search + Segmented Filter + Orphan Cleanup */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search
            className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search name, @username, email, or UID…"
            className="w-full h-10 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-workspace)] pl-10 pr-3.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-primary)]/35"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-workspace)] overflow-x-auto">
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
                onClick={() => setStatusFilter(opt.id)}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                  statusFilter === opt.id
                    ? 'bg-[var(--accent-soft)] text-[var(--accent-primary)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            data-testid="purge-orphaned-data-button"
            disabled={purgingOrphans}
            onClick={() => void handlePurgeOrphanedData()}
            title="Permanently wipe leftover chats, messages, and contacts belonging to previously deleted users"
            className="h-10 px-3.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-workspace)] hover:bg-[var(--bg-surface)] text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] inline-flex items-center gap-2 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            {purgingOrphans ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--accent-primary)]" aria-hidden="true" />
            ) : (
              <Eraser className="w-3.5 h-3.5 text-[var(--status-danger)]" aria-hidden="true" />
            )}
            <span>{purgingOrphans ? 'Cleaning…' : 'Clean deleted data'}</span>
          </button>
        </div>
      </div>

      {/* High-Density User Table */}
      <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-workspace)] overflow-hidden">
        {filteredUsers.length === 0 ? (
          <div className="p-12 text-center space-y-1.5">
            <p className="text-sm font-semibold text-[var(--text-primary)]">No matching users</p>
            <p className="text-xs text-[var(--text-muted)]">
              Adjust your search query or status filter to view accounts.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[780px]">
              <thead>
                <tr className="border-b border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  <th className="py-3 px-4">Account</th>
                  <th className="py-3 px-4">Email</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4">Joined</th>
                  <th className="py-3 px-4">Last Active</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-hairline)] text-sm">
                {filteredUsers.map((u) => {
                  const isSelf = u.uid === currentAdminUid;
                  const isBusy = busyUid === u.uid;
                  return (
                    <tr
                      key={u.uid}
                      className="hover:bg-[var(--bg-canvas)]/70 transition-colors"
                    >
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-3 min-w-0">
                          <UserAvatar
                            name={u.displayName}
                            avatarUrl={u.avatarUrl}
                            size="sm"
                            isOnline={u.isOnline && !u.isSuspended}
                          />
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-[var(--text-primary)] truncate max-w-[200px]">
                              {u.displayName}
                              {isSelf && (
                                <span className="ml-1.5 text-xs font-medium text-[var(--accent-primary)]">
                                  · Admin
                                </span>
                              )}
                            </p>
                            <p className="text-xs text-[var(--text-muted)] font-mono-tabular truncate max-w-[200px]">
                              @{u.username}
                            </p>
                          </div>
                        </div>
                      </td>

                      <td className="py-3 px-4 text-xs text-[var(--text-secondary)]">
                        <span className="block truncate max-w-[210px]" title={u.email || u.uid}>
                          {u.email || '—'}
                        </span>
                      </td>

                      <td className="py-3 px-4 text-xs whitespace-nowrap">
                        <span
                          className={`font-medium ${
                            u.isSuspended
                              ? 'text-[var(--status-danger)]'
                              : u.isOnline
                                ? 'text-[var(--status-online)]'
                                : 'text-[var(--text-secondary)]'
                          }`}
                        >
                          {u.isSuspended ? 'Suspended' : u.isOnline ? 'Online' : 'Offline'}
                        </span>
                        <span className="text-[var(--text-muted)]">
                          {' '}
                          · {u.onboardingCompleted ? 'Ready' : 'Pending'}
                        </span>
                      </td>

                      <td className="py-3 px-4 text-xs font-mono-tabular text-[var(--text-secondary)] whitespace-nowrap">
                        {formatDate(u.createdAt)}
                      </td>

                      <td className="py-3 px-4 text-xs font-mono-tabular text-[var(--text-muted)] whitespace-nowrap">
                        {u.isOnline && !u.isSuspended ? 'Active now' : formatRelative(u.lastSeenAt)}
                      </td>

                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleToggleDiscoverable(u)}
                            title={
                              u.discoverableByUsername
                                ? 'Hide from username search'
                                : 'Make discoverable in search'
                            }
                            className="h-8 px-2.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-surface)] text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] inline-flex items-center gap-1.5 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
                          >
                            {u.discoverableByUsername ? (
                              <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                            ) : (
                              <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
                            )}
                            <span>{u.discoverableByUsername ? 'Visible' : 'Hidden'}</span>
                          </button>

                          {!isSelf && (
                            <>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleToggleSuspend(u)}
                                className={`h-8 px-2.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0 ${
                                  u.isSuspended
                                    ? 'border-[var(--status-online)]/30 bg-[var(--status-online)]/10 text-[var(--status-online)] hover:bg-[var(--status-online)]/20'
                                    : 'border-[var(--status-warning)]/35 bg-[var(--status-warning)]/10 text-[var(--status-warning)] hover:bg-[var(--status-warning)]/20'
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

                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => setConfirmRemoveUser(u)}
                                aria-label={`Remove ${u.displayName}`}
                                title="Remove user data from platform"
                                className="h-8 px-2.5 rounded-lg border border-[var(--status-danger)]/30 bg-[var(--status-danger)]/10 hover:bg-[var(--status-danger)]/20 text-xs font-semibold text-[var(--status-danger)] inline-flex items-center gap-1.5 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
                              >
                                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                                <span>Remove</span>
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Confirmation Dialog for User Removal */}
      {confirmRemoveUser && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="remove-user-title"
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[2px] flex items-center justify-center p-4"
        >
          <div className="w-full max-w-md rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-workspace)] p-6 space-y-5 shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-[var(--status-danger)]/10 text-[var(--status-danger)] flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-5 h-5" aria-hidden="true" />
                </div>
                <div>
                  <h3
                    id="remove-user-title"
                    className="font-display text-base font-bold text-[var(--text-primary)]"
                  >
                    Delete user account?
                  </h3>
                  <p className="text-xs text-[var(--text-muted)]">
                    Immediately signs them out and revokes access for this account.
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={removing}
                onClick={() => setConfirmRemoveUser(null)}
                aria-label="Close confirmation"
                className="p-1 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3.5 space-y-1 text-xs">
              <p className="font-semibold text-[var(--text-primary)]">
                {confirmRemoveUser.displayName}{' '}
                <span className="font-normal text-[var(--text-muted)]">
                  (@{confirmRemoveUser.username})
                </span>
              </p>
              {confirmRemoveUser.email && (
                <p className="text-[var(--text-secondary)]">{confirmRemoveUser.email}</p>
              )}
              <p className="font-mono-tabular text-[11px] text-[var(--text-muted)] truncate">
                UID: {confirmRemoveUser.uid}
              </p>
            </div>

            <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
              Deleting this user immediately signs them out, permanently blocks this account from
              re-entering Kestrel, and erases every trace across the app: their profile, all direct
              chats (from both sides), all group messages, attachments, reactions, reply quotes,
              contacts, and memberships. They can rejoin only by creating a new account.
            </p>

            <div className="flex items-center justify-end gap-2.5 pt-1">
              <button
                type="button"
                disabled={removing}
                onClick={() => setConfirmRemoveUser(null)}
                className="h-9 px-4 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-surface)] text-xs font-semibold text-[var(--text-secondary)] transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={removing}
                onClick={() => void handleConfirmRemove()}
                className="h-9 px-4 rounded-lg bg-[var(--status-danger)] hover:opacity-90 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-opacity disabled:opacity-60 whitespace-nowrap"
              >
                {removing ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                <span>Remove user permanently</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
