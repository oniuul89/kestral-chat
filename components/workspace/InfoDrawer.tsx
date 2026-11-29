'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  AlertCircle,
  Ban,
  BellOff,
  Camera,
  Check,
  CheckCircle2,
  Eraser,
  FileText,
  Flag,
  Loader2,
  LogOut,
  Pencil,
  Pin,
  RotateCcw,
  Shield,
  Trash2,
  UserMinus,
  UserPlus,
  X,
} from 'lucide-react';
import { UserAvatar } from '@/components/ui/UserAvatar';
import { formatFileSize, formatLastSeen } from '@/lib/messaging/formatters';
import { canChangeMemberRole, canManageGroupMembers, canRemoveMember } from '@/lib/security/permissions';
import {
  BLUEPRINT_LIMITS,
  listDiscoverableUsers,
  searchUsersByUsername,
} from '@/lib/firebase/messaging';
import { processAvatarImageFile } from '@/lib/messaging/avatar';
import {
  GROUP_NICKNAME_MAX,
  validateGroupNickname,
} from '@/lib/messaging/group-nickname';
import { triggerAttachmentDownload } from '@/lib/firebase/attachments';
import type { ConversationSummary, MessageItem, PublicProfile } from '@/types/messaging';

interface InfoDrawerProps {
  conversation: ConversationSummary;
  messages: MessageItem[];
  currentUserId: string;
  currentUserProfileName?: string;
  initialEditNickname?: boolean;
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
  onUpdateGroupAvatar?: (avatarUrl: string) => Promise<void>;
  onUpdateMyGroupNickname?: (nickname: string) => Promise<void>;
  onNotifyError?: (message: string) => void;
}

export function InfoDrawer({
  conversation,
  messages,
  currentUserId,
  currentUserProfileName,
  initialEditNickname = false,
  onClose,
  onToggleMute,
  onTogglePin,
  onClearHistory,
  onToggleBlock,
  onToggleContact,
  onOpenReport,
  onGroupAction,
  onUpdateGroupMeta,
  onUpdateGroupAvatar,
  onUpdateMyGroupNickname,
  onNotifyError,
}: InfoDrawerProps) {
  const groupPhotoInputRef = useRef<HTMLInputElement>(null);
  const myMember = useMemo(
    () => conversation.members.find((m) => m.userId === currentUserId),
    [conversation.members, currentUserId]
  );
  const currentGroupNickname = myMember?.groupNickname ?? '';
  const effectiveMyGroupName =
    currentGroupNickname || currentUserProfileName || myMember?.displayName || 'You';

  const [editingGroup, setEditingGroup] = useState(false);
  const [groupTitle, setGroupTitle] = useState(conversation.title);
  const [groupDesc, setGroupDesc] = useState(conversation.description);
  const [editingNickname, setEditingNickname] = useState(
    () => Boolean(initialEditNickname) && conversation.type === 'group'
  );
  const [nicknameInput, setNicknameInput] = useState(() => currentGroupNickname);
  const [savingNickname, setSavingNickname] = useState(false);
  const [nicknameServerError, setNicknameServerError] = useState<string | null>(null);
  const [updatingPhoto, setUpdatingPhoto] = useState(false);
  const [addQuery, setAddQuery] = useState('');
  const [directoryUsers, setDirectoryUsers] = useState<PublicProfile[]>([]);
  const [directoryLoaded, setDirectoryLoaded] = useState(false);
  const [searchResults, setSearchResults] = useState<PublicProfile[]>([]);
  const [showAddMember, setShowAddMember] = useState(false);
  const [addingUserId, setAddingUserId] = useState<string | null>(null);

  const canManage = conversation.type === 'group' && canManageGroupMembers(conversation.myRole);
  const onlineMembersCount = conversation.members.filter((m) => m.isOnline).length;
  const loadingDirectory = showAddMember && !directoryLoaded;

  const nicknameValidation = useMemo(
    () => validateGroupNickname(nicknameInput, conversation.members, currentUserId),
    [nicknameInput, conversation.members, currentUserId]
  );

  const handleSaveNickname = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onUpdateMyGroupNickname || savingNickname) return;
    if (!nicknameValidation.valid) {
      setNicknameServerError(nicknameValidation.error);
      return;
    }
    setSavingNickname(true);
    setNicknameServerError(null);
    try {
      await onUpdateMyGroupNickname(nicknameValidation.normalized);
      setEditingNickname(false);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not update group name';
      setNicknameServerError(msg);
      onNotifyError?.(msg);
    } finally {
      setSavingNickname(false);
    }
  };

  const handleResetNickname = async () => {
    if (!onUpdateMyGroupNickname || savingNickname || !currentGroupNickname) return;
    setSavingNickname(true);
    setNicknameServerError(null);
    try {
      await onUpdateMyGroupNickname('');
      setNicknameInput('');
      setEditingNickname(false);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not reset group name';
      setNicknameServerError(msg);
      onNotifyError?.(msg);
    } finally {
      setSavingNickname(false);
    }
  };

  const existingMemberIds = useMemo(
    () => new Set(conversation.members.map((m) => m.userId)),
    [conversation.members]
  );

  useEffect(() => {
    if (!showAddMember || !canManage) return;
    let cancelled = false;
    listDiscoverableUsers(currentUserId, new Set(), new Set(), 40)
      .then((users) => {
        if (!cancelled) setDirectoryUsers(users);
      })
      .catch(() => {
        if (!cancelled) setDirectoryUsers([]);
      })
      .finally(() => {
        if (!cancelled) setDirectoryLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, [showAddMember, canManage, currentUserId]);

  const sharedAttachments = messages
    .filter((m) => !m.deletedAt && m.attachments.length > 0)
    .flatMap((m) => m.attachments);

  const handleSearchUsers = async (q: string) => {
    setAddQuery(q);
    if (q.trim().length < 2) {
      setSearchResults([]);
      return;
    }
    try {
      const users = await searchUsersByUsername(q, currentUserId, new Set(), new Set());
      setSearchResults(users);
    } catch {
      setSearchResults([]);
    }
  };

  const addCandidates = useMemo(() => {
    const q = addQuery.trim().toLowerCase();
    const seen = new Set<string>();
    const combined: PublicProfile[] = [];
    const pool = q.length >= 2 ? [...searchResults, ...directoryUsers] : directoryUsers;
    for (const u of pool) {
      if (existingMemberIds.has(u.id) || seen.has(u.id)) continue;
      if (
        q &&
        !u.displayName.toLowerCase().includes(q) &&
        !u.username.toLowerCase().includes(q)
      ) {
        continue;
      }
      seen.add(u.id);
      combined.push(u);
    }
    return combined;
  }, [addQuery, searchResults, directoryUsers, existingMemberIds]);

  const handleGroupPhotoChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !onUpdateGroupAvatar) return;
    setUpdatingPhoto(true);
    try {
      const dataUrl = await processAvatarImageFile(file);
      await onUpdateGroupAvatar(dataUrl);
    } catch (err) {
      onNotifyError?.(
        err instanceof Error ? err.message : 'Could not update group photo'
      );
    } finally {
      setUpdatingPhoto(false);
    }
  };

  const handleRemoveGroupPhoto = async () => {
    if (!onUpdateGroupAvatar || !conversation.avatarUrl || updatingPhoto) return;
    setUpdatingPhoto(true);
    try {
      await onUpdateGroupAvatar('');
    } catch (err) {
      onNotifyError?.(
        err instanceof Error ? err.message : 'Could not remove group photo'
      );
    } finally {
      setUpdatingPhoto(false);
    }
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
          {conversation.type === 'group' && canManage && onUpdateGroupAvatar ? (
            <>
              <input
                ref={groupPhotoInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                onChange={handleGroupPhotoChange}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => groupPhotoInputRef.current?.click()}
                disabled={updatingPhoto}
                aria-label="Change group photo"
                title="Change group photo"
                className="relative group rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)] disabled:opacity-60"
              >
                <UserAvatar
                  name={conversation.title}
                  avatarUrl={conversation.avatarUrl}
                  size="xl"
                  isGroup
                />
                <span className="absolute -bottom-0.5 -right-0.5 w-6 h-6 rounded-full bg-[var(--accent-primary)] text-white flex items-center justify-center ring-2 ring-[var(--bg-workspace)] shadow-xs group-hover:scale-105 transition-transform">
                  {updatingPhoto ? (
                    <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                  ) : (
                    <Camera className="w-3 h-3" aria-hidden="true" />
                  )}
                </span>
              </button>
            </>
          ) : (
            <UserAvatar
              name={conversation.title}
              avatarUrl={conversation.avatarUrl}
              size="xl"
              isGroup={conversation.type === 'group'}
              isOnline={conversation.peerUser?.isOnline ?? false}
            />
          )}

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
                    {onlineMembersCount > 0 ? ` · ${onlineMembersCount} online` : ''}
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
                <div className="flex flex-wrap items-center justify-center gap-3 pt-0.5">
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
                  {onUpdateGroupAvatar && (
                    <button
                      type="button"
                      onClick={() => groupPhotoInputRef.current?.click()}
                      disabled={updatingPhoto}
                      className="text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:underline disabled:opacity-50"
                    >
                      {conversation.avatarUrl ? 'Change photo' : 'Add photo'}
                    </button>
                  )}
                  {onUpdateGroupAvatar && conversation.avatarUrl && (
                    <button
                      type="button"
                      onClick={() => void handleRemoveGroupPhoto()}
                      disabled={updatingPhoto}
                      className="inline-flex items-center gap-1 text-xs font-medium text-[var(--status-danger)] hover:underline disabled:opacity-50"
                    >
                      <Trash2 className="w-3 h-3" aria-hidden="true" />
                      Remove photo
                    </button>
                  )}
                </div>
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

        {/* My Per-Group Name (Isolated from Profile) */}
        {conversation.type === 'group' && onUpdateMyGroupNickname && (
          <div
            data-testid="group-nickname-card"
            className="border-t border-[var(--border-hairline)] pt-4 space-y-2.5"
          >
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-xs font-semibold text-[var(--text-secondary)]">
                My Name in This Group
              </h4>
              {!editingNickname && (
                <button
                  type="button"
                  data-testid="edit-group-nickname-btn"
                  onClick={() => {
                    setNicknameInput(currentGroupNickname);
                    setNicknameServerError(null);
                    setEditingNickname(true);
                  }}
                  className="inline-flex items-center gap-1 text-xs font-medium text-[var(--accent-primary)] hover:underline"
                >
                  <Pencil className="w-3 h-3" aria-hidden="true" />
                  <span>{currentGroupNickname ? 'Change' : 'Set unique name'}</span>
                </button>
              )}
            </div>

            {editingNickname ? (
              <form
                onSubmit={handleSaveNickname}
                className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3 space-y-2.5"
              >
                <div className="space-y-1">
                  <input
                    type="text"
                    autoFocus
                    maxLength={GROUP_NICKNAME_MAX}
                    value={nicknameInput}
                    onChange={(e) => {
                      setNicknameInput(e.target.value);
                      setNicknameServerError(null);
                    }}
                    placeholder={currentUserProfileName || 'Enter a unique name for this group'}
                    aria-label="Your unique name in this group"
                    data-testid="group-nickname-input"
                    className="w-full h-9 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-workspace)] px-3 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-primary)]/30 focus:border-[var(--accent-primary)]"
                  />
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="text-[var(--text-muted)]">
                      Only for this group · profile stays unchanged
                    </span>
                    <span className="font-mono-tabular text-[var(--text-muted)] shrink-0">
                      {nicknameInput.trim().length}/{GROUP_NICKNAME_MAX}
                    </span>
                  </div>
                </div>

                {nicknameServerError || !nicknameValidation.valid ? (
                  <p className="flex items-start gap-1.5 text-[11px] text-[var(--status-danger)] leading-snug">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                    <span>
                      {nicknameServerError ||
                        (!nicknameValidation.valid ? nicknameValidation.error : '')}
                    </span>
                  </p>
                ) : !nicknameValidation.isClear &&
                  nicknameValidation.normalized !== currentGroupNickname ? (
                  <p className="flex items-center gap-1.5 text-[11px] text-[var(--status-online)]">
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>Unique in this group — ready to save</span>
                  </p>
                ) : null}

                <div className="flex items-center justify-between gap-2 pt-0.5">
                  {currentGroupNickname ? (
                    <button
                      type="button"
                      onClick={() => void handleResetNickname()}
                      disabled={savingNickname}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-50"
                    >
                      <RotateCcw className="w-3 h-3" aria-hidden="true" />
                      <span>Use profile name</span>
                    </button>
                  ) : (
                    <span />
                  )}

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingNickname(false);
                        setNicknameInput(currentGroupNickname);
                        setNicknameServerError(null);
                      }}
                      disabled={savingNickname}
                      className="px-2.5 py-1.5 rounded-lg text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-surface)]"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={
                        savingNickname ||
                        !nicknameValidation.valid ||
                        nicknameValidation.normalized === currentGroupNickname
                      }
                      className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-white inline-flex items-center gap-1.5 disabled:opacity-50"
                    >
                      {savingNickname && (
                        <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                      )}
                      <span>Save</span>
                    </button>
                  </div>
                </div>
              </form>
            ) : (
              <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2.5 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-semibold text-[var(--text-primary)] truncate">
                    {effectiveMyGroupName}
                  </p>
                  <span className="text-[10px] font-medium text-[var(--text-muted)] shrink-0">
                    {currentGroupNickname ? 'Group name' : 'Profile default'}
                  </span>
                </div>
                <p className="text-[11px] text-[var(--text-muted)] leading-snug">
                  Change how others see you in this group without changing your main profile.
                </p>
              </div>
            )}
          </div>
        )}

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
                  onClick={() => {
                    setShowAddMember((prev) => {
                      const next = !prev;
                      if (next) setDirectoryLoaded(false);
                      return next;
                    });
                  }}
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
                  onChange={(e) => void handleSearchUsers(e.target.value)}
                  placeholder="Search people by name or @username…"
                  className="w-full h-8 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-workspace)] px-2.5 text-xs text-[var(--text-primary)]"
                />
                <div className="max-h-40 overflow-y-auto space-y-1">
                  {loadingDirectory && addCandidates.length === 0 ? (
                    <div className="py-3 flex justify-center">
                      <Loader2 className="w-4 h-4 animate-spin text-[var(--accent-primary)]" />
                    </div>
                  ) : addCandidates.length === 0 ? (
                    <p className="py-2 text-center text-[11px] text-[var(--text-muted)]">
                      {addQuery.trim()
                        ? 'No matching users available to add.'
                        : 'Everyone discoverable is already in this group.'}
                    </p>
                  ) : (
                    addCandidates.map((u) => {
                      const busy = addingUserId === u.id;
                      return (
                        <div key={u.id} className="flex items-center justify-between gap-2 py-1">
                          <div className="flex items-center gap-2 min-w-0">
                            <UserAvatar
                              name={u.displayName}
                              avatarUrl={u.avatarUrl}
                              size="xs"
                              isOnline={u.isOnline}
                            />
                            <div className="min-w-0">
                              <p className="text-xs font-medium text-[var(--text-primary)] truncate">
                                {u.displayName}
                              </p>
                              <p className="text-[10px] text-[var(--text-muted)] truncate">
                                @{u.username}
                              </p>
                            </div>
                          </div>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={async () => {
                              setAddingUserId(u.id);
                              try {
                                await onGroupAction({ action: 'add', targetUserId: u.id });
                                setAddQuery('');
                                setSearchResults([]);
                              } finally {
                                setAddingUserId(null);
                              }
                            }}
                            className="px-2.5 py-1 rounded-md bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-white text-[11px] font-medium shrink-0 disabled:opacity-60"
                          >
                            {busy ? 'Adding…' : 'Add'}
                          </button>
                        </div>
                      );
                    })
                  )}
                </div>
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
                      {m.userId === currentUserId && onUpdateMyGroupNickname && (
                        <button
                          type="button"
                          onClick={() => {
                            setNicknameInput(currentGroupNickname);
                            setNicknameServerError(null);
                            setEditingNickname(true);
                          }}
                          title="Change my name in this group"
                          aria-label="Change my name in this group"
                          className="p-1.5 rounded-md text-[var(--text-muted)] hover:text-[var(--accent-primary)] hover:bg-[var(--bg-workspace)]"
                        >
                          <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      )}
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
