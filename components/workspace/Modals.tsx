'use client';

import React, { useEffect, useMemo, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { Check, CheckCheck, Download, Loader2, Search, X } from 'lucide-react';
import { UserAvatar } from '@/components/ui/UserAvatar';
import { formatMessageTime } from '@/lib/messaging/formatters';
import {
  BLUEPRINT_LIMITS,
  searchUsersByUsername,
  subscribeContacts,
} from '@/lib/firebase/messaging';
import { useFirebaseAuth } from '@/components/providers/FirebaseProvider';
import { useAttachmentUrl } from '@/hooks/useAttachmentUrl';
import { triggerAttachmentDownload } from '@/lib/firebase/attachments';
import type {
  AttachmentItem,
  ConversationSummary,
  MessageItem,
  PublicProfile,
} from '@/types/messaging';

export function NewDirectModal({
  open,
  onClose,
  onStartDirect,
}: {
  open: boolean;
  onClose: () => void;
  onStartDirect: (userId: string) => Promise<void>;
}) {
  if (!open) return null;
  return <NewDirectModalInner onClose={onClose} onStartDirect={onStartDirect} />;
}

function NewDirectModalInner({
  onClose,
  onStartDirect,
}: {
  onClose: () => void;
  onStartDirect: (userId: string) => Promise<void>;
}) {
  const { profile } = useFirebaseAuth();
  const [query, setQuery] = useState('');
  const [contacts, setContacts] = useState<PublicProfile[]>([]);
  const [results, setResults] = useState<PublicProfile[]>([]);
  const [loading, setLoading] = useState(false);

  const contactIds = useMemo(() => new Set(contacts.map((c) => c.id)), [contacts]);
  const emptyBlocks = useMemo(() => new Set<string>(), []);

  useEffect(() => {
    if (!profile?.id) return;
    return subscribeContacts(profile.id, setContacts);
  }, [profile?.id]);

  useEffect(() => {
    if (!profile?.id || query.trim().length < 2) {
      return;
    }
    const t = setTimeout(async () => {
      setLoading(true);
      try {
        const users = await searchUsersByUsername(query, profile.id, contactIds, emptyBlocks);
        setResults(users);
      } finally {
        setLoading(false);
      }
    }, 200);
    return () => clearTimeout(t);
  }, [query, profile?.id, contactIds, emptyBlocks]);

  const list = query.trim().length >= 2 ? results : contacts;

  return (
    <Dialog.Root open onOpenChange={(v) => !v && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-[min(440px,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] p-5 shadow-xl">
          <div className="flex items-center justify-between mb-4">
            <Dialog.Title className="font-display text-lg font-bold text-[var(--text-primary)]">
              New Direct Message
            </Dialog.Title>
            <Dialog.Close asChild>
              <button
                type="button"
                aria-label="Close dialog"
                className="p-1.5 rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-surface)]"
              >
                <X className="w-4 h-4" />
              </button>
            </Dialog.Close>
          </div>

          <div className="relative mb-3">
            <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search by @username or name…"
              className="w-full h-10 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] pl-9 pr-3 text-sm text-[var(--text-primary)]"
            />
          </div>

          <div className="max-h-72 overflow-y-auto space-y-1">
            {loading ? (
              <div className="py-6 flex justify-center">
                <Loader2 className="w-5 h-5 animate-spin text-[var(--accent-primary)]" />
              </div>
            ) : list.length === 0 ? (
              <p className="py-6 text-center text-xs text-[var(--text-muted)]">
                {query.trim().length >= 2
                  ? 'No users found matching that query.'
                  : 'Type a username above to find someone.'}
              </p>
            ) : (
              list.map((u) => (
                <button
                  key={u.id}
                  type="button"
                  onClick={async () => {
                    await onStartDirect(u.id);
                    onClose();
                  }}
                  className="w-full flex items-center gap-3 p-2.5 rounded-xl hover:bg-[var(--bg-surface)] text-left transition-colors"
                >
                  <UserAvatar
                    name={u.displayName}
                    avatarUrl={u.avatarUrl}
                    size="sm"
                    isOnline={u.isOnline}
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-[var(--text-primary)] truncate">
                      {u.displayName}
                    </p>
                    <p className="text-xs text-[var(--text-muted)] truncate">@{u.username}</p>
                  </div>
                </button>
              ))
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function NewGroupModal({
  open,
  onClose,
  onCreateGroup,
}: {
  open: boolean;
  onClose: () => void;
  onCreateGroup: (payload: { title: string; description: string; memberIds: string[] }) => Promise<void>;
}) {
  if (!open) return null;
  return <NewGroupModalInner onClose={onClose} onCreateGroup={onCreateGroup} />;
}

function NewGroupModalInner({
  onClose,
  onCreateGroup,
}: {
  onClose: () => void;
  onCreateGroup: (payload: { title: string; description: string; memberIds: string[] }) => Promise<void>;
}) {
  const { profile } = useFirebaseAuth();
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [query, setQuery] = useState('');
  const [contacts, setContacts] = useState<PublicProfile[]>([]);
  const [results, setResults] = useState<PublicProfile[]>([]);
  const [selected, setSelected] = useState<Map<string, PublicProfile>>(new Map());
  const [submitting, setSubmitting] = useState(false);

  const contactIds = useMemo(() => new Set(contacts.map((c) => c.id)), [contacts]);
  const emptyBlocks = useMemo(() => new Set<string>(), []);

  useEffect(() => {
    if (!profile?.id) return;
    return subscribeContacts(profile.id, setContacts);
  }, [profile?.id]);

  useEffect(() => {
    if (!profile?.id || query.trim().length < 2) {
      return;
    }
    const t = setTimeout(async () => {
      const users = await searchUsersByUsername(query, profile.id, contactIds, emptyBlocks);
      setResults(users);
    }, 200);
    return () => clearTimeout(t);
  }, [query, profile?.id, contactIds, emptyBlocks]);

  const toggleUser = (u: PublicProfile) => {
    setSelected((prev) => {
      const next = new Map(prev);
      if (next.has(u.id)) next.delete(u.id);
      else next.set(u.id, u);
      return next;
    });
  };

  const candidates = query.trim().length >= 2 ? results : contacts;

  return (
    <Dialog.Root open onOpenChange={(v) => !v && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-[min(460px,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] p-5 shadow-xl">
          <div className="flex items-center justify-between mb-4">
            <Dialog.Title className="font-display text-lg font-bold text-[var(--text-primary)]">
              Create Group Chat
            </Dialog.Title>
            <Dialog.Close asChild>
              <button
                type="button"
                aria-label="Close dialog"
                className="p-1.5 rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-surface)]"
              >
                <X className="w-4 h-4" />
              </button>
            </Dialog.Close>
          </div>

          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!title.trim() || selected.size === 0) return;
              setSubmitting(true);
              try {
                await onCreateGroup({
                  title: title.trim().slice(0, BLUEPRINT_LIMITS.GROUP_TITLE_MAX),
                  description: description.trim().slice(0, BLUEPRINT_LIMITS.GROUP_DESC_MAX),
                  memberIds: Array.from(selected.keys()),
                });
                onClose();
              } finally {
                setSubmitting(false);
              }
            }}
            className="space-y-3.5"
          >
            <div>
              <label htmlFor="grp-title" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Group name
              </label>
              <input
                id="grp-title"
                type="text"
                maxLength={BLUEPRINT_LIMITS.GROUP_TITLE_MAX}
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Engineering Weekly"
                className="w-full h-10 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 text-sm text-[var(--text-primary)]"
              />
            </div>

            <div>
              <label htmlFor="grp-desc" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Description (optional)
              </label>
              <input
                id="grp-desc"
                type="text"
                maxLength={BLUEPRINT_LIMITS.GROUP_DESC_MAX}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Topics, links, and planning"
                className="w-full h-10 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 text-sm text-[var(--text-primary)]"
              />
            </div>

            <div>
              <label htmlFor="grp-search" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Participants ({selected.size} selected)
              </label>
              <input
                id="grp-search"
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Filter contacts or search username…"
                className="w-full h-9 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 text-xs text-[var(--text-primary)]"
              />
            </div>

            <div className="max-h-44 overflow-y-auto space-y-1 border border-[var(--border-hairline)] rounded-xl p-1.5 bg-[var(--bg-canvas)]">
              {candidates.length === 0 ? (
                <p className="py-4 text-center text-xs text-[var(--text-muted)]">
                  Search by username to add participants.
                </p>
              ) : (
                candidates.map((u) => {
                  const checked = selected.has(u.id);
                  return (
                    <button
                      key={u.id}
                      type="button"
                      onClick={() => toggleUser(u)}
                      className={`w-full flex items-center justify-between gap-2 p-2 rounded-lg text-left transition-colors ${
                        checked ? 'bg-[var(--accent-soft)]' : 'hover:bg-[var(--bg-surface)]'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <UserAvatar name={u.displayName} avatarUrl={u.avatarUrl} size="xs" />
                        <span className="text-xs font-medium text-[var(--text-primary)] truncate">
                          {u.displayName} (@{u.username})
                        </span>
                      </div>
                      {checked && <Check className="w-4 h-4 text-[var(--accent-primary)] shrink-0" />}
                    </button>
                  );
                })
              )}
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={onClose}
                className="h-10 px-4 rounded-xl text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-surface)]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting || !title.trim() || selected.size === 0}
                className="h-10 px-4 rounded-xl bg-[var(--accent-primary)] text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Create Group
              </button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function ForwardModal({
  message,
  conversations,
  onClose,
  onForward,
}: {
  message: MessageItem | null;
  conversations: ConversationSummary[];
  onClose: () => void;
  onForward: (message: MessageItem, targetIds: string[]) => Promise<void>;
}) {
  if (!message) return null;
  return (
    <ForwardModalInner
      key={message.id}
      message={message}
      conversations={conversations}
      onClose={onClose}
      onForward={onForward}
    />
  );
}

function ForwardModalInner({
  message,
  conversations,
  onClose,
  onForward,
}: {
  message: MessageItem;
  conversations: ConversationSummary[];
  onClose: () => void;
  onForward: (message: MessageItem, targetIds: string[]) => Promise<void>;
}) {
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [sending, setSending] = useState(false);

  return (
    <Dialog.Root open onOpenChange={(v) => !v && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-[min(420px,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] p-5 shadow-xl">
          <div className="flex items-center justify-between mb-3">
            <Dialog.Title className="font-display text-lg font-bold text-[var(--text-primary)]">
              Forward Message
            </Dialog.Title>
            <Dialog.Close asChild>
              <button type="button" aria-label="Close" className="p-1.5 rounded-lg text-[var(--text-muted)]">
                <X className="w-4 h-4" />
              </button>
            </Dialog.Close>
          </div>

          <div className="mb-3 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3 text-xs text-[var(--text-secondary)] truncate">
            {message.body || `[${message.messageType}]`}
          </div>

          <div className="max-h-60 overflow-y-auto space-y-1 mb-4">
            {conversations.map((c) => {
              const active = selectedIds.includes(c.id);
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() =>
                    setSelectedIds((prev) =>
                      prev.includes(c.id) ? prev.filter((x) => x !== c.id) : [...prev, c.id]
                    )
                  }
                  className={`w-full flex items-center justify-between gap-2 p-2.5 rounded-xl text-left ${
                    active ? 'bg-[var(--accent-soft)]' : 'hover:bg-[var(--bg-surface)]'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <UserAvatar name={c.title} avatarUrl={c.avatarUrl} size="sm" isGroup={c.type === 'group'} />
                    <span className="text-sm font-medium text-[var(--text-primary)] truncate">
                      {c.title}
                    </span>
                  </div>
                  {active && <Check className="w-4 h-4 text-[var(--accent-primary)] shrink-0" />}
                </button>
              );
            })}
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="h-9 px-4 rounded-xl text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-surface)]"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={selectedIds.length === 0 || sending}
              onClick={async () => {
                setSending(true);
                try {
                  await onForward(message, selectedIds);
                  onClose();
                } finally {
                  setSending(false);
                }
              }}
              className="h-9 px-4 rounded-xl bg-[var(--accent-primary)] text-white text-xs font-semibold disabled:opacity-50"
            >
              Forward ({selectedIds.length})
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function MessageInfoModal({
  message,
  onClose,
}: {
  message: MessageItem | null;
  onClose: () => void;
}) {
  if (!message) return null;

  return (
    <Dialog.Root open={Boolean(message)} onOpenChange={(v) => !v && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-[min(420px,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] p-5 shadow-xl">
          <div className="flex items-center justify-between mb-4">
            <Dialog.Title className="font-display text-lg font-bold text-[var(--text-primary)]">
              Message Delivery Info
            </Dialog.Title>
            <Dialog.Close asChild>
              <button type="button" aria-label="Close" className="p-1.5 rounded-lg text-[var(--text-muted)]">
                <X className="w-4 h-4" />
              </button>
            </Dialog.Close>
          </div>

          <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3 text-xs text-[var(--text-primary)] mb-4">
            <p className="line-clamp-3">{message.body || `[${message.messageType}]`}</p>
            <p className="mt-1.5 font-mono-tabular text-[11px] text-[var(--text-muted)]">
              Sent {formatMessageTime(message.createdAt)}
            </p>
          </div>

          <div className="space-y-2 max-h-64 overflow-y-auto">
            {message.receipts.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)]">No recipient receipts recorded yet.</p>
            ) : (
              message.receipts.map((rc) => (
                <div
                  key={rc.userId}
                  className="flex items-center justify-between gap-3 py-2 border-b border-[var(--border-hairline)] last:border-0"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <UserAvatar name={rc.displayName} avatarUrl={rc.avatarUrl} size="sm" />
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-[var(--text-primary)] truncate">
                        {rc.displayName}
                      </p>
                      <p className="text-[11px] text-[var(--text-muted)]">@{rc.username}</p>
                    </div>
                  </div>
                  <div className="text-right text-[11px] font-mono-tabular">
                    {rc.readAt ? (
                      <span className="inline-flex items-center gap-1 text-[var(--status-online)]">
                        <CheckCheck className="w-3.5 h-3.5" />
                        Read {formatMessageTime(rc.readAt)}
                      </span>
                    ) : rc.deliveredAt ? (
                      <span className="inline-flex items-center gap-1 text-[var(--text-secondary)]">
                        <CheckCheck className="w-3.5 h-3.5" />
                        Delivered {formatMessageTime(rc.deliveredAt)}
                      </span>
                    ) : (
                      <span className="text-[var(--text-muted)]">Pending</span>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function ImageLightboxModal({
  attachment,
  onClose,
}: {
  attachment: AttachmentItem | null;
  onClose: () => void;
}) {
  const { resolvedUrl, loading, error, retry } = useAttachmentUrl(
    attachment?.url,
    attachment?.mimeType
  );
  const [downloading, setDownloading] = useState(false);

  if (!attachment) return null;

  const handleDownload = async () => {
    if (downloading) return;
    setDownloading(true);
    try {
      await triggerAttachmentDownload(attachment);
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex flex-col items-center justify-center p-4">
      <div className="absolute top-4 right-4 flex items-center gap-2">
        <button
          type="button"
          onClick={() => void handleDownload()}
          disabled={downloading || loading}
          className="h-10 px-3.5 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-medium inline-flex items-center gap-1.5 disabled:opacity-60"
        >
          {downloading ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <Download className="w-4 h-4" />
          )}
          Download
        </button>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close image preview"
          className="w-10 h-10 rounded-xl bg-white/10 hover:bg-white/20 text-white flex items-center justify-center"
        >
          <X className="w-5 h-5" />
        </button>
      </div>
      {loading ? (
        <div className="flex flex-col items-center gap-2 text-white/80">
          <Loader2 className="w-7 h-7 animate-spin" />
          <p className="text-xs">Loading image…</p>
        </div>
      ) : error || !resolvedUrl ? (
        <div className="flex flex-col items-center gap-3 text-white/85">
          <p className="text-sm">Image could not be loaded.</p>
          <button
            type="button"
            onClick={retry}
            className="h-9 px-4 rounded-xl bg-white/15 hover:bg-white/25 text-xs font-semibold"
          >
            Retry
          </button>
        </div>
      ) : (
        <img
          src={resolvedUrl}
          alt={attachment.fileName}
          referrerPolicy="no-referrer"
          className="max-h-[84vh] max-w-[92vw] rounded-xl object-contain"
        />
      )}
      <p className="mt-3 text-xs text-white/75">{attachment.fileName}</p>
    </div>
  );
}

export function ReportModal({
  targetUserId,
  onClose,
  onSubmitReport,
}: {
  targetUserId: string | null;
  onClose: () => void;
  onSubmitReport: (payload: { reportedUserId: string; reason: string; details: string }) => Promise<void>;
}) {
  const [reason, setReason] = useState('spam');
  const [details, setDetails] = useState('');
  const [submitting, setSubmitting] = useState(false);

  if (!targetUserId) return null;

  return (
    <Dialog.Root open={Boolean(targetUserId)} onOpenChange={(v) => !v && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-[min(400px,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] p-5 shadow-xl">
          <div className="flex items-center justify-between mb-3">
            <Dialog.Title className="font-display text-lg font-bold text-[var(--text-primary)]">
              Report User
            </Dialog.Title>
            <Dialog.Close asChild>
              <button type="button" aria-label="Close" className="p-1.5 rounded-lg text-[var(--text-muted)]">
                <X className="w-4 h-4" />
              </button>
            </Dialog.Close>
          </div>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setSubmitting(true);
              try {
                await onSubmitReport({
                  reportedUserId: targetUserId,
                  reason,
                  details: details.slice(0, BLUEPRINT_LIMITS.REPORT_DETAILS_MAX),
                });
                onClose();
              } finally {
                setSubmitting(false);
              }
            }}
            className="space-y-3"
          >
            <div>
              <label htmlFor="report-reason" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Reason
              </label>
              <select
                id="report-reason"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                className="w-full h-10 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 text-sm text-[var(--text-primary)]"
              >
                <option value="spam">Spam or unsolicited messages</option>
                <option value="harassment">Harassment or abuse</option>
                <option value="impersonation">Impersonation</option>
                <option value="inappropriate_content">Inappropriate content</option>
                <option value="other">Other</option>
              </select>
            </div>
            <div>
              <label htmlFor="report-details" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Details (optional)
              </label>
              <textarea
                id="report-details"
                rows={3}
                maxLength={BLUEPRINT_LIMITS.REPORT_DETAILS_MAX}
                value={details}
                onChange={(e) => setDetails(e.target.value)}
                className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-sm text-[var(--text-primary)] resize-none"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={onClose}
                className="h-9 px-4 rounded-xl text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-surface)]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="h-9 px-4 rounded-xl bg-[var(--status-danger)] text-white text-xs font-semibold"
              >
                {submitting ? 'Submitting...' : 'Submit Report'}
              </button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
