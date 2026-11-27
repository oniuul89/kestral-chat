'use client';

import React, { useState } from 'react';
import { motion } from 'motion/react';
import {
  Ban,
  BellOff,
  Check,
  Eraser,
  FileText,
  Flag,
  LogOut,
  Pin,
  Shield,
  UserMinus,
  UserPlus,
  X,
} from 'lucide-react';
import { UserAvatar } from '@/components/ui/UserAvatar';
import { formatFileSize, formatLastSeen } from '@/lib/messaging/formatters';
import { canChangeMemberRole, canManageGroupMembers, canRemoveMember } from '@/lib/security/permissions';
import { BLUEPRINT_LIMITS, searchUsersByUsername } from '@/lib/firebase/messaging';
import { triggerAttachmentDownload } from '@/lib/firebase/attachments';
import type { ConversationSummary, MessageItem, PublicProfile } from '@/types/messaging';

interface InfoDrawerProps {
  conversation: ConversationSummary;
  messages: MessageItem[];
  currentUserId: string;
  onClose: () => void;
  onToggleMute: () => void;
  onTogglePin: () => void;
  onClearHistory: () => void;
  onToggleBlock: (targetUserId: string, block: boolean) => void;
  onToggleContact: (targetUserId: string, add: boolean) => void;
  onOpenReport: (targetUserId: string) => void;
  onGroupAction: (payload: {
    action: 'add' | 'remove' | 'role';
    targetUserId: string;
    role?: 'admin' | 'member';
  }) => Promise<void>;
  onUpdateGroupMeta: (title: string, description: string) => Promise<void>;
}

export function InfoDrawer({
  conversation,
  messages,
  currentUserId,
  onClose,
  onToggleMute,
  onTogglePin,
  onClearHistory,
  onToggleBlock,
  onToggleContact,
  onOpenReport,
  onGroupAction,
  onUpdateGroupMeta,
}: InfoDrawerProps) {
  const [editingGroup, setEditingGroup] = useState(false);
  const [groupTitle, setGroupTitle] = useState(conversation.title);
  const [groupDesc, setGroupDesc] = useState(conversation.description);
  const [addQuery, setAddQuery] = useState('');
  const [searchResults, setSearchResults] = useState<PublicProfile[]>([]);
  const [showAddMember, setShowAddMember] = useState(false);

  const canManage = conversation.type === 'group' && canManageGroupMembers(conversation.myRole);

  const sharedAttachments = messages
    .filter((m) => !m.deletedAt && m.attachments.length > 0)
    .flatMap((m) => m.attachments);

  const handleSearchUsers = async (q: string) => {
    setAddQuery(q);
    if (q.trim().length < 2) {
      setSearchResults([]);
      return;
    }
    const existingIds = new Set(conversation.members.map((m) => m.userId));
    const users = await searchUsersByUsername(q, currentUserId, new Set(), new Set());
    setSearchResults(users.filter((u) => !existingIds.has(u.id)));
  };

  return (
    <div className="fixed inset-0 z-40 flex justify-end xl:static xl:z-auto xl:block shrink-0 h-full">
      <div
        onClick={onClose}
        aria-hidden="true"
        className="fixed inset-0 bg-black/40 backdrop-blur-[1px] xl:hidden"
      />
      <motion.aside
        initial={{ opacity: 0, x: 24 }}
        animate={{ opacity: 1, x: 0 }}
        exit={{ opacity: 0, x: 24 }}
        transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
        aria-label="Conversation Details"
        className="relative z-10 w-[min(340px,100vw)] xl:w-[320px] shrink-0 border-l border-[var(--border-hairline)] bg-[var(--bg-workspace)] flex flex-col h-full shadow-2xl xl:shadow-none"
      >
      <div className="h-16 px-4 border-b border-[var(--border-hairline)] flex items-center justify-between shrink-0">
        <h3 className="font-display text-base font-semibold text-[var(--text-primary)]">
          {conversation.type === 'group' ? 'Group Details' : 'Contact Info'}
        </h3>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close details panel"
          className="w-9 h-9 rounded-lg flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface)]"
        >
          <X className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-6">
        {/* Identity Header */}
        <div className="flex flex-col items-center text-center space-y-2.5 pt-2">
          <UserAvatar
            name={conversation.title}
            avatarUrl={conversation.avatarUrl}
            size="xl"
            isGroup={conversation.type === 'group'}
            isOnline={conversation.peerUser?.isOnline ?? false}
          />

          {editingGroup ? (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                await onUpdateGroupMeta(groupTitle, groupDesc);
                setEditingGroup(false);
              }}
              className="w-full space-y-2 text-left"
            >
              <input
                type="text"
                maxLength={BLUEPRINT_LIMITS.GROUP_TITLE_MAX}
                value={groupTitle}
                onChange={(e) => setGroupTitle(e.target.value)}
                required
                className="w-full h-9 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 text-sm text-[var(--text-primary)]"
              />
              <textarea
                rows={2}
                maxLength={BLUEPRINT_LIMITS.GROUP_DESC_MAX}
                value={groupDesc}
                onChange={(e) => setGroupDesc(e.target.value)}
                placeholder="Group description"
                className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-xs text-[var(--text-primary)] resize-none"
              />
              <div className="flex gap-2 justify-end">
                <button
                  type="button"
                  onClick={() => setEditingGroup(false)}
                  className="px-3 py-1.5 rounded-lg text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-surface)]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-[var(--accent-primary)] text-white"
                >
                  Save
                </button>
              </div>
            </form>
          ) : (
            <>
              <div>
                <h4 className="font-display text-lg font-bold text-[var(--text-primary)]">
                  {conversation.title}
                </h4>
                {conversation.type === 'direct' && conversation.peerUser && (
                  <p className="text-xs text-[var(--text-muted)]">
                    @{conversation.peerUser.username} ·{' '}
                    {conversation.peerUser.isOnline
                      ? 'Online'
                      : formatLastSeen(conversation.peerUser.lastSeenAt)}
                  </p>
                )}
                {conversation.type === 'group' && (
                  <p className="text-xs text-[var(--text-muted)]">
                    {conversation.members.length} participants
                  </p>
                )}
              </div>

              {(conversation.peerUser?.bio || conversation.description) && (
                <p className="text-xs text-[var(--text-secondary)] leading-relaxed max-w-[26ch]">
                  {conversation.type === 'direct'
                    ? conversation.peerUser?.bio
                    : conversation.description}
                </p>
              )}

              {canManage && (
                <button
                  type="button"
                  onClick={() => {
                    setGroupTitle(conversation.title);
                    setGroupDesc(conversation.description);
                    setEditingGroup(true);
                  }}
                  className="text-xs font-medium text-[var(--accent-primary)] hover:underline"
                >
                  Edit group details
                </button>
              )}
            </>
          )}
        </div>

        {/* Quick Actions */}
        <div className="space-y-1 border-t border-[var(--border-hairline)] pt-4">
          <button
            type="button"
            onClick={onToggleMute}
            className="w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-sm text-[var(--text-primary)] hover:bg-[var(--bg-surface)] transition-colors"
          >
            <span className="flex items-center gap-2.5">
              <BellOff className="w-4 h-4 text-[var(--text-secondary)]" aria-hidden="true" />
              Notifications
            </span>
            <span className="text-xs text-[var(--text-muted)]">
              {conversation.isMuted ? 'Muted' : 'Active'}
            </span>
          </button>

          <button
            type="button"
            onClick={onTogglePin}
            className="w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-sm text-[var(--text-primary)] hover:bg-[var(--bg-surface)] transition-colors"
          >
            <span className="flex items-center gap-2.5">
              <Pin className="w-4 h-4 text-[var(--text-secondary)]" aria-hidden="true" />
              Pin conversation
            </span>
            <span className="text-xs text-[var(--text-muted)]">
              {conversation.isPinned ? 'Pinned' : 'Off'}
            </span>
          </button>

          {conversation.type === 'direct' && conversation.peerUser && (
            <button
              type="button"
              onClick={() =>
                onToggleContact(
                  conversation.peerUser!.id,
                  !conversation.peerUser!.isContact
                )
              }
              className="w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-sm text-[var(--text-primary)] hover:bg-[var(--bg-surface)] transition-colors"
            >
              <span className="flex items-center gap-2.5">
                {conversation.peerUser.isContact ? (
                  <Check className="w-4 h-4 text-[var(--status-online)]" aria-hidden="true" />
                ) : (
                  <UserPlus className="w-4 h-4 text-[var(--text-secondary)]" aria-hidden="true" />
                )}
                {conversation.peerUser.isContact ? 'Saved in Contacts' : 'Add to Contacts'}
              </span>
            </button>
          )}
        </div>

        {/* Group Members */}
        {conversation.type === 'group' && (
          <div className="border-t border-[var(--border-hairline)] pt-4 space-y-3">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-semibold text-[var(--text-secondary)]">
                Members ({conversation.members.length})
              </h4>
              {canManage && (
                <button
                  type="button"
                  onClick={() => setShowAddMember((v) => !v)}
                  className="inline-flex items-center gap-1 text-xs font-medium text-[var(--accent-primary)] hover:underline"
                >
                  <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />
                  Add
                </button>
              )}
            </div>

            {showAddMember && canManage && (
              <div className="space-y-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-2.5">
                <input
                  type="text"
                  value={addQuery}
                  onChange={(e) => handleSearchUsers(e.target.value)}
                  placeholder="Search username to add…"
                  className="w-full h-8 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-workspace)] px-2.5 text-xs text-[var(--text-primary)]"
                />
                {searchResults.map((u) => (
                  <div key={u.id} className="flex items-center justify-between gap-2 py-1">
                    <span className="text-xs text-[var(--text-primary)] truncate">
                      {u.displayName} (@{u.username})
                    </span>
                    <button
                      type="button"
                      onClick={async () => {
                        await onGroupAction({ action: 'add', targetUserId: u.id });
                        setAddQuery('');
                        setSearchResults([]);
                        setShowAddMember(false);
                      }}
                      className="px-2 py-1 rounded bg-[var(--accent-primary)] text-white text-[11px] font-medium"
                    >
                      Add
                    </button>
                  </div>
                ))}
              </div>
            )}

            <div className="space-y-1.5">
              {conversation.members.map((m) => {
                const removable = canRemoveMember(
                  currentUserId,
                  conversation.myRole,
                  m.userId,
                  m.role
                );
                const roleToggleable = canChangeMemberRole(
                  conversation.myRole,
                  m.role,
                  m.role === 'admin' ? 'member' : 'admin'
                );

                return (
                  <div
                    key={m.userId}
                    className="flex items-center justify-between gap-2 py-1.5 px-1 rounded-lg hover:bg-[var(--bg-surface)]"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <UserAvatar
                        name={m.displayName}
                        avatarUrl={m.avatarUrl}
                        size="sm"
                        isOnline={m.isOnline}
                      />
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-[var(--text-primary)] truncate">
                          {m.displayName}
                          {m.userId === currentUserId ? ' (You)' : ''}
                        </p>
                        <p className="text-[11px] text-[var(--text-muted)] truncate">
                          @{m.username}
                          {m.role !== 'member' ? ` · ${m.role}` : ''}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      {roleToggleable && (
                        <button
                          type="button"
                          onClick={() =>
                            onGroupAction({
                              action: 'role',
                              targetUserId: m.userId,
                              role: m.role === 'admin' ? 'member' : 'admin',
                            })
                          }
                          title={m.role === 'admin' ? 'Remove admin' : 'Make admin'}
                          aria-label={m.role === 'admin' ? `Demote ${m.displayName}` : `Promote ${m.displayName}`}
                          className="p-1.5 rounded-md text-[var(--text-muted)] hover:text-[var(--accent-primary)] hover:bg-[var(--bg-workspace)]"
                        >
                          <Shield className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      )}
                      {removable && m.userId !== currentUserId && (
                        <button
                          type="button"
                          onClick={() => onGroupAction({ action: 'remove', targetUserId: m.userId })}
                          title="Remove member"
                          aria-label={`Remove ${m.displayName}`}
                          className="p-1.5 rounded-md text-[var(--text-muted)] hover:text-[var(--status-danger)] hover:bg-[var(--bg-workspace)]"
                        >
                          <UserMinus className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Shared Media & Files */}
        <div className="border-t border-[var(--border-hairline)] pt-4 space-y-2.5">
          <h4 className="text-xs font-semibold text-[var(--text-secondary)]">
            Shared Media &amp; Files ({sharedAttachments.length})
          </h4>
          {sharedAttachments.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)]">No attachments shared yet.</p>
          ) : (
            <div className="space-y-1.5">
              {sharedAttachments.slice(0, 8).map((att) => (
                <button
                  key={att.id}
                  type="button"
                  onClick={() => void triggerAttachmentDownload(att)}
                  className="w-full text-left flex items-center gap-2.5 p-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-surface)] transition-colors"
                >
                  <FileText className="w-4 h-4 text-[var(--accent-primary)] shrink-0" aria-hidden="true" />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-medium text-[var(--text-primary)] truncate">
                      {att.fileName}
                    </p>
                    <p className="text-[11px] font-mono-tabular text-[var(--text-muted)]">
                      {formatFileSize(att.fileSize)}
                    </p>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Safety & Danger Actions */}
        <div className="border-t border-[var(--border-hairline)] pt-4 space-y-1">
          <button
            type="button"
            onClick={onClearHistory}
            className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-sm text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)] transition-colors"
          >
            <Eraser className="w-4 h-4" aria-hidden="true" />
            <span>Clear chat history</span>
          </button>

          {conversation.type === 'group' && (
            <button
              type="button"
              onClick={() => onGroupAction({ action: 'remove', targetUserId: currentUserId })}
              className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-sm text-[var(--status-danger)] hover:bg-[var(--status-danger)]/10 transition-colors"
            >
              <LogOut className="w-4 h-4" aria-hidden="true" />
              <span>Leave group</span>
            </button>
          )}

          {conversation.type === 'direct' && conversation.peerUser && (
            <>
              <button
                type="button"
                onClick={() =>
                  onToggleBlock(
                    conversation.peerUser!.id,
                    !conversation.peerUser!.isBlocked
                  )
                }
                className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-sm text-[var(--status-danger)] hover:bg-[var(--status-danger)]/10 transition-colors"
              >
                <Ban className="w-4 h-4" aria-hidden="true" />
                <span>
                  {conversation.peerUser.isBlocked
                    ? `Unblock ${conversation.peerUser.displayName}`
                    : `Block ${conversation.peerUser.displayName}`}
                </span>
              </button>
              <button
                type="button"
                onClick={() => onOpenReport(conversation.peerUser!.id)}
                className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-sm text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] transition-colors"
              >
                <Flag className="w-4 h-4" aria-hidden="true" />
                <span>Report user</span>
              </button>
            </>
          )}
        </div>
      </div>
      </motion.aside>
    </div>
  );
}
