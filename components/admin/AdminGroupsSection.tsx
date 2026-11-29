'use client';

import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Loader2,
  Search,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { UserAvatar } from '@/components/ui/UserAvatar';
import {
  filterAdminGroups,
  formatStorageBytes,
  type AdminConversationRecord,
  type AdminConversationTelemetry,
  type AdminGroupMemberRecord,
} from '@/lib/admin/analytics';
import {
  adminDeleteGroup,
  fetchAdminGroupMembers,
} from '@/lib/firebase/admin';

interface AdminGroupsSectionProps {
  conversations: AdminConversationRecord[];
  telemetryByConv: Record<string, AdminConversationTelemetry>;
  onNotify: (title: string, tone?: 'info' | 'success' | 'error') => void;
  onGroupDeleted: (conversationId: string) => void;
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

export function AdminGroupsSection({
  conversations,
  telemetryByConv,
  onNotify,
  onGroupDeleted,
}: AdminGroupsSectionProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [inspectGroup, setInspectGroup] = useState<AdminConversationRecord | null>(null);
  const [members, setMembers] = useState<AdminGroupMemberRecord[]>([]);
  const [loadingMembers, setLoadingMembers] = useState(false);

  const [confirmDeleteGroup, setConfirmDeleteGroup] = useState<AdminConversationRecord | null>(null);
  const [deleting, setDeleting] = useState(false);

  const groups = useMemo(
    () => filterAdminGroups(conversations, searchQuery),
    [conversations, searchQuery]
  );

  const handleOpenMembers = async (group: AdminConversationRecord) => {
    setInspectGroup(group);
    setMembers([]);
    setLoadingMembers(true);
    try {
      const list = await fetchAdminGroupMembers(group.id);
      setMembers(list);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not load group members', 'error');
    } finally {
      setLoadingMembers(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!confirmDeleteGroup) return;
    setDeleting(true);
    try {
      await adminDeleteGroup(confirmDeleteGroup.id);
      onGroupDeleted(confirmDeleteGroup.id);
      onNotify(`Deleted group "${confirmDeleteGroup.title || 'Untitled Group'}"`, 'success');
      if (inspectGroup?.id === confirmDeleteGroup.id) {
        setInspectGroup(null);
      }
      setConfirmDeleteGroup(null);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not delete group', 'error');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-4" data-testid="admin-groups-section">
      {/* Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search
            className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search group name, description, or ID…"
            className="w-full h-10 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-workspace)] pl-10 pr-3.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-primary)]/35"
          />
        </div>

        <p className="text-xs font-mono-tabular text-[var(--text-secondary)]">
          Showing {groups.length.toLocaleString()} group{groups.length === 1 ? '' : 's'}
        </p>
      </div>

      {/* High-Density Groups Table */}
      <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-workspace)] overflow-hidden">
        {groups.length === 0 ? (
          <div className="p-12 text-center space-y-1.5">
            <p className="text-sm font-semibold text-[var(--text-primary)]">No groups found</p>
            <p className="text-xs text-[var(--text-muted)]">
              Group chat spaces created by Kestrel users will appear here automatically.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[780px]">
              <thead>
                <tr className="border-b border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  <th className="py-3 px-4">Group</th>
                  <th className="py-3 px-4 text-right">Members</th>
                  <th className="py-3 px-4 text-right">Messages</th>
                  <th className="py-3 px-4 text-right">Data Stored</th>
                  <th className="py-3 px-4">Created</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-hairline)] text-sm">
                {groups.map((g) => {
                  const tel = telemetryByConv[g.id];
                  const dataBytes = (tel?.messageBytes ?? 0) + (tel?.attachmentBytes ?? 0);
                  return (
                    <tr
                      key={g.id}
                      className="hover:bg-[var(--bg-canvas)]/70 transition-colors"
                    >
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-3 min-w-0">
                          <UserAvatar
                            name={g.title || 'Group'}
                            avatarUrl={g.avatarUrl ?? null}
                            size="sm"
                          />
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-[var(--text-primary)] truncate max-w-[240px]">
                              {g.title || 'Untitled Group'}
                            </p>
                            <p className="text-xs text-[var(--text-muted)] truncate max-w-[260px]">
                              {g.description || g.lastMessagePreview || 'No messages yet'}
                            </p>
                          </div>
                        </div>
                      </td>

                      <td className="py-3 px-4 text-right text-xs font-mono-tabular font-semibold text-[var(--text-primary)] whitespace-nowrap">
                        {tel ? tel.memberCount.toLocaleString() : '—'}
                      </td>

                      <td className="py-3 px-4 text-right text-xs font-mono-tabular text-[var(--text-secondary)] whitespace-nowrap">
                        {tel ? tel.messageCount.toLocaleString() : '—'}
                      </td>

                      <td className="py-3 px-4 text-right text-xs font-mono-tabular text-[var(--text-secondary)] whitespace-nowrap">
                        {tel ? formatStorageBytes(dataBytes) : '—'}
                      </td>

                      <td className="py-3 px-4 text-xs font-mono-tabular text-[var(--text-muted)] whitespace-nowrap">
                        {formatDate(g.createdAt)}
                      </td>

                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => void handleOpenMembers(g)}
                            className="h-8 px-2.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-surface)] text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
                          >
                            <Users className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Members</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => setConfirmDeleteGroup(g)}
                            className="h-8 px-2.5 rounded-lg border border-[var(--status-danger)]/30 bg-[var(--status-danger)]/10 hover:bg-[var(--status-danger)]/20 text-xs font-semibold text-[var(--status-danger)] inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Delete</span>
                          </button>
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

      {/* Group Members Inspector Modal */}
      {inspectGroup && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="inspect-group-title"
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[2px] flex items-center justify-center p-4"
        >
          <div className="w-full max-w-lg rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-workspace)] overflow-hidden shadow-xl">
            <div className="px-5 py-4 border-b border-[var(--border-hairline)] flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <UserAvatar
                  name={inspectGroup.title || 'Group'}
                  avatarUrl={inspectGroup.avatarUrl ?? null}
                  size="sm"
                />
                <div className="min-w-0">
                  <h3
                    id="inspect-group-title"
                    className="font-display text-base font-bold text-[var(--text-primary)] truncate"
                  >
                    {inspectGroup.title || 'Untitled Group'}
                  </h3>
                  <p className="text-xs text-[var(--text-muted)] font-mono-tabular">
                    {members.length} member{members.length === 1 ? '' : 's'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setInspectGroup(null)}
                aria-label="Close member list"
                className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <div className="max-h-[380px] overflow-y-auto divide-y divide-[var(--border-hairline)]">
              {loadingMembers ? (
                <div className="py-12 flex items-center justify-center gap-2 text-xs text-[var(--text-muted)]">
                  <Loader2 className="w-4 h-4 animate-spin text-[var(--accent-primary)]" />
                  <span>Loading group members…</span>
                </div>
              ) : members.length === 0 ? (
                <div className="py-12 text-center text-xs text-[var(--text-muted)]">
                  No members found in this group.
                </div>
              ) : (
                members.map((m) => (
                  <div
                    key={m.userId}
                    className="px-5 py-3 flex items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <UserAvatar
                        name={m.displayName}
                        avatarUrl={m.avatarUrl}
                        size="sm"
                      />
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-[var(--text-primary)] truncate">
                          {m.displayName}
                        </p>
                        <p className="text-xs text-[var(--text-muted)] font-mono-tabular truncate">
                          @{m.username}
                        </p>
                      </div>
                    </div>
                    <div className="text-right shrink-0 text-xs">
                      <p className="font-semibold capitalize text-[var(--text-primary)]">
                        {m.role}
                      </p>
                      <p className="text-[11px] font-mono-tabular text-[var(--text-muted)]">
                        Joined {formatDate(m.joinedAt)}
                      </p>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Confirmation Dialog for Group Deletion */}
      {confirmDeleteGroup && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-group-title"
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
                    id="delete-group-title"
                    className="font-display text-base font-bold text-[var(--text-primary)]"
                  >
                    Delete group permanently?
                  </h3>
                  <p className="text-xs text-[var(--text-muted)]">
                    All messages, attachments, and memberships will be erased.
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={deleting}
                onClick={() => setConfirmDeleteGroup(null)}
                aria-label="Close confirmation"
                className="p-1 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3.5 text-xs space-y-1">
              <p className="font-semibold text-[var(--text-primary)]">
                {confirmDeleteGroup.title || 'Untitled Group'}
              </p>
              <p className="font-mono-tabular text-[var(--text-muted)]">
                {telemetryByConv[confirmDeleteGroup.id]?.memberCount ?? 0} members ·{' '}
                {telemetryByConv[confirmDeleteGroup.id]?.messageCount ?? 0} messages
              </p>
            </div>

            <div className="flex items-center justify-end gap-2.5">
              <button
                type="button"
                disabled={deleting}
                onClick={() => setConfirmDeleteGroup(null)}
                className="h-9 px-4 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-surface)] text-xs font-semibold text-[var(--text-secondary)]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={() => void handleConfirmDelete()}
                className="h-9 px-4 rounded-lg bg-[var(--status-danger)] hover:opacity-90 text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-60 whitespace-nowrap"
              >
                {deleting ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                <span>Delete group</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
