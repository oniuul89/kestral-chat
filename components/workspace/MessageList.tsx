'use client';

import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertCircle,
  ArrowDown,
  Check,
  CheckCheck,
  Clock,
  Copy,
  Download,
  FileText,
  Forward,
  Info,
  Loader2,
  MoreHorizontal,
  Pause,
  Pencil,
  Play,
  Reply,
  RotateCcw,
  Smile,
  Trash2,
} from 'lucide-react';
import { UserAvatar } from '@/components/ui/UserAvatar';
import {
  buildMessageTimeline,
  formatDuration,
  formatFileSize,
  formatMessageTime,
} from '@/lib/messaging/formatters';
import { canDeleteMessage, canEditMessage } from '@/lib/security/permissions';
import {
  doesMessageMentionUser,
  parseMessageTextSegments,
} from '@/lib/messaging/mentions';
import { useAttachmentUrl } from '@/hooks/useAttachmentUrl';
import { triggerAttachmentDownload } from '@/lib/firebase/attachments';
import type { AttachmentItem, ConversationMemberItem, MessageItem } from '@/types/messaging';

const QUICK_REACTIONS = ['👍', '❤️', '😂', '🎉', '🔥', '👀'];

interface MessageListProps {
  conversationId: string;
  messages: MessageItem[];
  members?: ConversationMemberItem[];
  currentUserId: string;
  currentUsername?: string;
  isGroup: boolean;
  lastReadAt: string | null;
  hasMore: boolean;
  loadingOlder: boolean;
  loadingInitial: boolean;
  typingUsers: string[];
  onLoadOlder: () => Promise<void>;
  onReply: (msg: MessageItem) => void;
  onEdit: (msg: MessageItem) => void;
  onDelete: (msg: MessageItem) => void;
  onForward: (msg: MessageItem) => void;
  onShowInfo: (msg: MessageItem) => void;
  onToggleReaction: (messageId: string, emoji: string) => void;
  onRetrySend: (msg: MessageItem) => void;
  onOpenImage: (att: AttachmentItem) => void;
  onCopyText: (text: string) => void;
}

function VoiceAttachmentPlayer({
  attachment,
  isOwn,
}: {
  attachment: AttachmentItem;
  isOwn: boolean;
}) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const { resolvedUrl, loading, error, retry } = useAttachmentUrl(
    attachment.url,
    attachment.mimeType
  );
  const [playing, setPlaying] = useState(false);
  const [playbackError, setPlaybackError] = useState<string | null>(null);
  const [currentSec, setCurrentSec] = useState(0);
  const [durationSec, setDurationSec] = useState(
    attachment.durationMs ? attachment.durationMs / 1000 : 0
  );

  useEffect(() => {
    const el = audioRef.current;
    if (!el || !resolvedUrl) return;
    el.load();
  }, [resolvedUrl]);

  const togglePlay = () => {
    if (loading) return;
    if (error || playbackError) {
      setPlaybackError(null);
      retry();
      return;
    }
    const el = audioRef.current;
    if (!el || !resolvedUrl) return;
    if (playing) {
      el.pause();
    } else {
      el.play().catch(() => {
        setPlaybackError('Unable to play audio');
      });
    }
  };

  const handleSeek = (e: React.MouseEvent<HTMLDivElement>) => {
    const el = audioRef.current;
    if (!el || !durationSec || !resolvedUrl) return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    el.currentTime = ratio * durationSec;
    setCurrentSec(ratio * durationSec);
  };

  const progress = durationSec > 0 ? Math.min(100, (currentSec / durationSec) * 100) : 0;
  const activeError = error || playbackError;

  return (
    <div
      className={`flex items-center gap-3 rounded-xl px-3 py-2 min-w-[220px] ${
        isOwn
          ? 'bg-white/15 text-white'
          : 'bg-[var(--bg-surface)] text-[var(--text-primary)] border border-[var(--border-hairline)]'
      }`}
    >
      {resolvedUrl && (
        <audio
          ref={audioRef}
          src={resolvedUrl}
          preload="auto"
          playsInline
          onPlay={() => {
            setPlaybackError(null);
            setPlaying(true);
          }}
          onPause={() => setPlaying(false)}
          onEnded={() => {
            setPlaying(false);
            setCurrentSec(0);
          }}
          onTimeUpdate={(e) => setCurrentSec(e.currentTarget.currentTime)}
          onLoadedMetadata={(e) => {
            if (Number.isFinite(e.currentTarget.duration) && e.currentTarget.duration > 0) {
              setDurationSec(e.currentTarget.duration);
            }
          }}
          onError={() => {
            setPlaying(false);
            setPlaybackError('Unable to play audio');
          }}
        />
      )}
      <button
        type="button"
        onClick={togglePlay}
        disabled={loading}
        aria-label={
          loading
            ? 'Loading voice message'
            : activeError
              ? 'Retry loading voice message'
              : playing
                ? 'Pause voice message'
                : 'Play voice message'
        }
        className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 transition-colors disabled:opacity-70 ${
          isOwn
            ? 'bg-white text-[var(--accent-primary)] hover:bg-blue-50'
            : 'bg-[var(--accent-primary)] text-white hover:bg-[var(--accent-primary-hover)]'
        }`}
      >
        {loading ? (
          <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
        ) : activeError ? (
          <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
        ) : playing ? (
          <Pause className="w-3.5 h-3.5" aria-hidden="true" />
        ) : (
          <Play className="w-3.5 h-3.5 ml-0.5" aria-hidden="true" />
        )}
      </button>

      <div className="flex-1 min-w-0 space-y-1">
        {activeError ? (
          <p className="text-[11px] opacity-90 truncate">Audio unavailable — tap to retry</p>
        ) : (
          <div
            role="progressbar"
            aria-valuenow={Math.round(progress)}
            aria-valuemin={0}
            aria-valuemax={100}
            onClick={handleSeek}
            className={`h-1.5 rounded-full overflow-hidden cursor-pointer ${
              isOwn ? 'bg-white/25' : 'bg-[var(--border-hairline)]'
            }`}
          >
            <div
              className={`h-full transition-all duration-100 ${
                isOwn ? 'bg-white' : 'bg-[var(--accent-primary)]'
              }`}
              style={{ width: `${progress}%` }}
            />
          </div>
        )}
        <div className="flex items-center justify-between text-[10px] font-mono-tabular opacity-85">
          <span>{loading ? 'Loading…' : formatDuration(currentSec * 1000)}</span>
          <span>{formatDuration(durationSec * 1000)}</span>
        </div>
      </div>
    </div>
  );
}

function ImageAttachmentTile({
  attachment,
  isOwn,
  onOpenImage,
}: {
  attachment: AttachmentItem;
  isOwn: boolean;
  onOpenImage: (att: AttachmentItem) => void;
}) {
  const { resolvedUrl, loading, error, retry } = useAttachmentUrl(
    attachment.url,
    attachment.mimeType
  );
  const [brokenUrl, setBrokenUrl] = useState<string | null>(null);
  const imgBroken = Boolean(resolvedUrl && brokenUrl === resolvedUrl);

  if (loading) {
    return (
      <div
        className={`h-44 w-56 rounded-xl flex items-center justify-center border ${
          isOwn
            ? 'bg-white/10 border-white/15 text-white/80'
            : 'bg-[var(--bg-surface)] border-[var(--border-hairline)] text-[var(--text-muted)]'
        }`}
      >
        <Loader2 className="w-5 h-5 animate-spin" aria-hidden="true" />
      </div>
    );
  }

  if (error || imgBroken || !resolvedUrl) {
    return (
      <button
        type="button"
        onClick={() => {
          setBrokenUrl(null);
          retry();
        }}
        className={`flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-xs border transition-colors ${
          isOwn
            ? 'bg-white/15 border-white/20 text-white hover:bg-white/20'
            : 'bg-[var(--bg-canvas)] border-[var(--border-hairline)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface)]'
        }`}
      >
        <RotateCcw className="w-4 h-4 shrink-0" aria-hidden="true" />
        <div className="min-w-0 text-left">
          <p className="font-medium truncate max-w-[180px]">{attachment.fileName}</p>
          <p className="text-[11px] opacity-80">Image unavailable — tap to retry</p>
        </div>
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={() => onOpenImage(attachment)}
      className="block rounded-xl overflow-hidden border border-black/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
    >
      <img
        src={resolvedUrl}
        alt={attachment.fileName}
        referrerPolicy="no-referrer"
        onError={() => setBrokenUrl(resolvedUrl)}
        className="max-h-72 w-auto object-cover"
      />
    </button>
  );
}

function FileAttachmentTile({
  attachment,
  isOwn,
}: {
  attachment: AttachmentItem;
  isOwn: boolean;
}) {
  const [downloading, setDownloading] = useState(false);
  const [downloadFailed, setDownloadFailed] = useState(false);

  const handleDownload = async () => {
    if (downloading) return;
    setDownloading(true);
    setDownloadFailed(false);
    try {
      await triggerAttachmentDownload(attachment);
    } catch {
      setDownloadFailed(true);
    } finally {
      setDownloading(false);
    }
  };

  return (
    <button
      type="button"
      onClick={() => void handleDownload()}
      disabled={downloading}
      className={`w-full text-left flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs transition-colors disabled:opacity-75 ${
        isOwn
          ? 'bg-white/15 hover:bg-white/20 text-white'
          : 'bg-[var(--bg-canvas)] hover:bg-[var(--bg-surface)] text-[var(--text-primary)] border border-[var(--border-hairline)]'
      }`}
    >
      <FileText className="w-4 h-4 shrink-0" aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <p className="font-medium truncate">{attachment.fileName}</p>
        <p className="font-mono-tabular opacity-75">
          {downloadFailed ? 'Download failed — tap to retry' : formatFileSize(attachment.fileSize)}
        </p>
      </div>
      {downloading ? (
        <Loader2 className="w-4 h-4 shrink-0 animate-spin opacity-80" aria-hidden="true" />
      ) : (
        <Download className="w-4 h-4 shrink-0 opacity-80" aria-hidden="true" />
      )}
    </button>
  );
}

export function MessageList({
  conversationId,
  messages,
  members,
  currentUserId,
  currentUsername,
  isGroup,
  lastReadAt,
  hasMore,
  loadingOlder,
  loadingInitial,
  typingUsers,
  onLoadOlder,
  onReply,
  onEdit,
  onDelete,
  onForward,
  onShowInfo,
  onToggleReaction,
  onRetrySend,
  onOpenImage,
  onCopyText,
}: MessageListProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [isNearBottom, setIsNearBottom] = useState(true);
  const [unseenCount, setUnseenCount] = useState(0);
  const [reactionPickerMsgId, setReactionPickerMsgId] = useState<string | null>(null);
  const prevMsgCountRef = useRef(0);
  const prevScrollHeightRef = useRef(0);
  const restoringScrollRef = useRef(false);

  const memberById = useMemo(() => {
    const map = new Map<string, ConversationMemberItem>();
    for (const m of members ?? []) {
      map.set(m.userId, m);
    }
    return map;
  }, [members]);

  const knownUsernames = useMemo(() => {
    const set = new Set<string>();
    for (const m of members ?? []) {
      if (m.username) set.add(m.username.toLowerCase());
    }
    return set;
  }, [members]);

  const timeline = useMemo(
    () =>
      buildMessageTimeline(messages, {
        currentUserId,
        isGroup,
        lastReadAt,
      }),
    [messages, currentUserId, isGroup, lastReadAt]
  );

  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;

    if (restoringScrollRef.current) {
      const delta = el.scrollHeight - prevScrollHeightRef.current;
      el.scrollTop = el.scrollTop + delta;
      restoringScrollRef.current = false;
      prevMsgCountRef.current = messages.length;
      return;
    }

    const prevCount = prevMsgCountRef.current;
    if (prevCount === 0 && messages.length > 0) {
      el.scrollTop = el.scrollHeight;
    } else if (messages.length > prevCount) {
      const newest = messages[messages.length - 1];
      if (newest?.senderId === currentUserId) {
        // Instant scroll on own send so rapid-fire messages feel immediate
        el.scrollTop = el.scrollHeight;
        requestAnimationFrame(() => setUnseenCount(0));
      } else if (isNearBottom) {
        el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
        requestAnimationFrame(() => setUnseenCount(0));
      } else {
        const added = messages.length - prevCount;
        requestAnimationFrame(() => setUnseenCount((c) => c + added));
      }
    }
    prevMsgCountRef.current = messages.length;
  }, [messages, isNearBottom, currentUserId, conversationId]);

  const handleScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
    const near = distance < 140;
    setIsNearBottom(near);
    if (near) setUnseenCount(0);
  };

  const handleLoadOlderClick = async () => {
    const el = scrollRef.current;
    if (el) {
      prevScrollHeightRef.current = el.scrollHeight;
      restoringScrollRef.current = true;
    }
    await onLoadOlder();
  };

  const scrollToMessage = (id: string) => {
    const node = document.getElementById(`msg-${id}`);
    if (node) {
      node.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  };

  if (loadingInitial) {
    return (
      <div className="flex-1 overflow-y-auto p-6 space-y-4">
        {[1, 2, 3, 4].map((i) => (
          <div
            key={i}
            className={`flex ${i % 2 === 0 ? 'justify-end' : 'justify-start'}`}
          >
            <div className="h-12 w-56 rounded-2xl bg-[var(--bg-surface)] animate-pulse" />
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className="relative flex-1 min-h-0 flex flex-col bg-[var(--bg-workspace)]">
      <div
        ref={scrollRef}
        onScroll={handleScroll}
        data-testid="message-scroll-container"
        className="flex-1 overflow-y-auto px-3 sm:px-6 py-4 space-y-1"
      >
        {hasMore && (
          <div className="flex justify-center pb-3">
            <button
              type="button"
              onClick={handleLoadOlderClick}
              disabled={loadingOlder}
              className="inline-flex items-center gap-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface)] transition-colors disabled:opacity-60"
            >
              {loadingOlder && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
              <span>{loadingOlder ? 'Loading history…' : 'Load older messages'}</span>
            </button>
          </div>
        )}

        {messages.length === 0 ? (
          <div className="h-full min-h-[260px] flex flex-col items-center justify-center text-center px-4">
            <p className="font-display text-base font-semibold text-[var(--text-primary)]">
              Start the conversation
            </p>
            <p className="mt-1 text-xs text-[var(--text-muted)] max-w-xs">
              Messages you send here are delivered in real time and saved to your conversation history.
            </p>
          </div>
        ) : (
          timeline.map((entry) => {
            if (entry.kind === 'date') {
              return (
                <div key={entry.id} className="flex items-center justify-center py-3">
                  <span className="text-[11px] font-medium text-[var(--text-muted)] px-3 py-1 rounded-md bg-[var(--bg-canvas)] border border-[var(--border-hairline)]">
                    {entry.label}
                  </span>
                </div>
              );
            }

            if (entry.kind === 'unread') {
              return (
                <div key={entry.id} className="flex items-center gap-3 py-2">
                  <div className="flex-1 h-px bg-[var(--accent-primary)]/40" />
                  <span className="text-[11px] font-semibold text-[var(--accent-primary)] whitespace-nowrap">
                    {entry.count} unread {entry.count === 1 ? 'message' : 'messages'}
                  </span>
                  <div className="flex-1 h-px bg-[var(--accent-primary)]/40" />
                </div>
              );
            }

            const { message: msg, isFirstInGroup, isLastInGroup, showSenderName } = entry;

            if (msg.messageType === 'system') {
              return (
                <div key={msg.id} className="flex justify-center py-2">
                  <span className="text-xs text-[var(--text-muted)]">{msg.body}</span>
                </div>
              );
            }

            const isOwn = msg.senderId === currentUserId;
            const isDeleted = Boolean(msg.deletedAt);
            const isMentioningMe =
              isGroup && !isOwn && !isDeleted && doesMessageMentionUser(msg.body, currentUsername);
            const liveMember = memberById.get(msg.senderId);
            const resolvedSenderName = liveMember?.displayName || msg.senderName;
            const resolvedSenderAvatar = liveMember ? liveMember.avatarUrl : msg.senderAvatarUrl;

            // Asymmetric grouped corners for subtle optical clustering
            const bubbleRadius = isOwn
              ? `${isFirstInGroup ? 'rounded-tr-2xl' : 'rounded-tr-md'} ${
                  isLastInGroup ? 'rounded-br-md' : 'rounded-br-md'
                } rounded-l-2xl`
              : `${isFirstInGroup ? 'rounded-tl-2xl' : 'rounded-tl-md'} ${
                  isLastInGroup ? 'rounded-bl-md' : 'rounded-bl-md'
                } rounded-r-2xl`;

            return (
              <motion.div
                key={msg.clientMessageId || msg.id}
                id={`msg-${msg.id}`}
                initial={{ opacity: 0, y: 3 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.09, ease: [0.16, 1, 0.3, 1] }}
                className={`group flex items-end gap-2 min-w-0 ${
                  isOwn ? 'justify-end' : 'justify-start'
                } ${isFirstInGroup ? 'mt-2.5' : 'mt-0.5'}`}
              >
                {!isOwn && isGroup && (
                  <div className="w-7 shrink-0">
                    {isLastInGroup && (
                      <UserAvatar
                        name={resolvedSenderName}
                        avatarUrl={resolvedSenderAvatar}
                        size="xs"
                      />
                    )}
                  </div>
                )}

                <div
                  className={`flex flex-col min-w-0 ${
                    isOwn ? 'items-end' : 'items-start'
                  } max-w-[min(68ch,82%)]`}
                >
                  {showSenderName && (
                    <span className="text-[11px] font-semibold text-[var(--text-secondary)] mb-1 ml-1">
                      {resolvedSenderName}
                    </span>
                  )}

                  <div className={`flex items-center gap-1.5 max-w-full min-w-0 ${isOwn ? 'flex-row-reverse' : 'flex-row'}`}>
                    {/* Bubble */}
                    <div
                      data-mentioned-me={isMentioningMe ? 'true' : undefined}
                      className={`kestrel-chat-bubble relative min-w-0 max-w-full px-[var(--chat-bubble-px)] py-[var(--chat-bubble-py)] text-[length:var(--chat-font-size)] leading-[1.48] break-words ${bubbleRadius} ${
                        isDeleted
                          ? 'border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-muted)] italic'
                          : isOwn
                            ? 'bg-[var(--accent-primary)] text-white shadow-xs'
                            : isMentioningMe
                              ? 'bg-[var(--accent-soft)] text-[var(--text-primary)] border border-[var(--accent-primary)]/45 ring-1 ring-[var(--accent-primary)]/20'
                              : 'bg-[var(--bg-elevated)] text-[var(--text-primary)] border border-[var(--border-hairline)]'
                      }`}
                    >
                      {msg.forwardedFromId && !isDeleted && (
                        <div
                          className={`flex items-center gap-1 text-[11px] mb-1 ${
                            isOwn ? 'text-blue-100/90' : 'text-[var(--text-muted)]'
                          }`}
                        >
                          <Forward className="w-3 h-3" aria-hidden="true" />
                          <span>Forwarded</span>
                        </div>
                      )}

                      {msg.replyTo && !isDeleted && (
                        <button
                          type="button"
                          onClick={() => scrollToMessage(msg.replyTo!.id)}
                          className={`w-full min-w-0 max-w-full overflow-hidden text-left mb-2 rounded-lg px-2.5 py-1.5 text-xs transition-colors ${
                            isOwn
                              ? 'bg-white/15 hover:bg-white/20 text-white'
                              : 'bg-[var(--bg-canvas)] hover:bg-[var(--bg-surface)] text-[var(--text-secondary)] border border-[var(--border-hairline)]'
                          }`}
                        >
                          <p className="font-semibold truncate">{msg.replyTo.senderName}</p>
                          <p className="truncate opacity-85">
                            {msg.replyTo.deletedAt
                              ? 'Message deleted'
                              : msg.replyTo.body || `[${msg.replyTo.messageType}]`}
                          </p>
                        </button>
                      )}

                      {isDeleted ? (
                        <p className="text-xs">This message was deleted</p>
                      ) : (
                        <>
                          {/* Attachments */}
                          {msg.attachments.length > 0 && (
                            <div className="space-y-2 mb-1.5">
                              {msg.attachments.map((att) => {
                                if (att.mimeType.startsWith('image/')) {
                                  return (
                                    <ImageAttachmentTile
                                      key={att.id}
                                      attachment={att}
                                      isOwn={isOwn}
                                      onOpenImage={onOpenImage}
                                    />
                                  );
                                }
                                if (att.mimeType.startsWith('audio/')) {
                                  return (
                                    <VoiceAttachmentPlayer
                                      key={att.id}
                                      attachment={att}
                                      isOwn={isOwn}
                                    />
                                  );
                                }
                                return (
                                  <FileAttachmentTile
                                    key={att.id}
                                    attachment={att}
                                    isOwn={isOwn}
                                  />
                                );
                              })}
                            </div>
                          )}

                          {msg.body && (
                            <p className="whitespace-pre-wrap">
                              {isGroup
                                ? parseMessageTextSegments(
                                    msg.body,
                                    knownUsernames,
                                    currentUsername
                                  ).map((seg, idx) =>
                                    seg.type === 'mention' ? (
                                      <span
                                        key={`${idx}-${seg.username}`}
                                        className={`inline-block font-semibold rounded px-1 py-0.5 leading-tight ${
                                          isOwn
                                            ? 'bg-white/20 text-white'
                                            : seg.isSelf
                                              ? 'bg-[var(--accent-primary)] text-white'
                                              : 'bg-[var(--accent-soft)] text-[var(--accent-primary)]'
                                        }`}
                                      >
                                        {seg.value}
                                      </span>
                                    ) : (
                                      <React.Fragment key={idx}>{seg.value}</React.Fragment>
                                    )
                                  )
                                : msg.body}
                            </p>
                          )}
                        </>
                      )}

                      {/* Timestamp + Edit + Delivery Status */}
                      <div
                        className={`mt-1 flex items-center justify-end gap-1.5 text-[10px] font-mono-tabular ${
                          isDeleted
                            ? 'text-[var(--text-muted)]'
                            : isOwn
                              ? 'text-blue-100/85'
                              : 'text-[var(--text-muted)]'
                        }`}
                      >
                        {msg.editedAt && !isDeleted && <span>edited</span>}
                        <span>{formatMessageTime(msg.createdAt)}</span>
                        {isOwn && !isDeleted && (
                          <span aria-label={`Status: ${msg.status}`} title={`Status: ${msg.status}`}>
                            {msg.status === 'sending' && (
                              <Clock className="w-3 h-3 opacity-80" aria-hidden="true" />
                            )}
                            {msg.status === 'sent' && (
                              <Check className="w-3.5 h-3.5 opacity-90" aria-hidden="true" />
                            )}
                            {msg.status === 'delivered' && (
                              <CheckCheck className="w-3.5 h-3.5 opacity-90" aria-hidden="true" />
                            )}
                            {msg.status === 'read' && (
                              <CheckCheck className="w-3.5 h-3.5 text-emerald-300" aria-hidden="true" />
                            )}
                            {msg.status === 'failed' && (
                              <AlertCircle className="w-3.5 h-3.5 text-red-200" aria-hidden="true" />
                            )}
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Contextual Message Actions (Hover on desktop, visible trigger on focus/menu) */}
                    {!isDeleted && msg.status !== 'sending' && msg.status !== 'failed' && (
                      <div className="relative flex items-center gap-0.5 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                        <button
                          type="button"
                          onClick={() => onReply(msg)}
                          aria-label="Reply to message"
                          title="Reply"
                          className="w-7 h-7 rounded-lg flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface)]"
                        >
                          <Reply className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            setReactionPickerMsgId((curr) => (curr === msg.id ? null : msg.id))
                          }
                          aria-label="React to message"
                          title="React"
                          className="w-7 h-7 rounded-lg flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface)]"
                        >
                          <Smile className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>

                        <DropdownMenu.Root>
                          <DropdownMenu.Trigger asChild>
                            <button
                              type="button"
                              aria-label="Message actions"
                              className="w-7 h-7 rounded-lg flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface)]"
                            >
                              <MoreHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          </DropdownMenu.Trigger>
                          <DropdownMenu.Portal>
                            <DropdownMenu.Content
                              align={isOwn ? 'end' : 'start'}
                              sideOffset={4}
                              className="z-50 min-w-[164px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] p-1 shadow-lg text-xs"
                            >
                              <DropdownMenu.Item
                                onSelect={() => onReply(msg)}
                                className="flex items-center gap-2 px-2.5 py-2 rounded-lg text-[var(--text-primary)] hover:bg-[var(--bg-surface)] outline-none cursor-pointer"
                              >
                                <Reply className="w-3.5 h-3.5" aria-hidden="true" />
                                <span>Reply</span>
                              </DropdownMenu.Item>
                              {msg.body && (
                                <DropdownMenu.Item
                                  onSelect={() => onCopyText(msg.body)}
                                  className="flex items-center gap-2 px-2.5 py-2 rounded-lg text-[var(--text-primary)] hover:bg-[var(--bg-surface)] outline-none cursor-pointer"
                                >
                                  <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                                  <span>Copy text</span>
                                </DropdownMenu.Item>
                              )}
                              <DropdownMenu.Item
                                onSelect={() => onForward(msg)}
                                className="flex items-center gap-2 px-2.5 py-2 rounded-lg text-[var(--text-primary)] hover:bg-[var(--bg-surface)] outline-none cursor-pointer"
                              >
                                <Forward className="w-3.5 h-3.5" aria-hidden="true" />
                                <span>Forward</span>
                              </DropdownMenu.Item>
                              <DropdownMenu.Item
                                onSelect={() => onShowInfo(msg)}
                                className="flex items-center gap-2 px-2.5 py-2 rounded-lg text-[var(--text-primary)] hover:bg-[var(--bg-surface)] outline-none cursor-pointer"
                              >
                                <Info className="w-3.5 h-3.5" aria-hidden="true" />
                                <span>Message info</span>
                              </DropdownMenu.Item>
                              {canEditMessage(currentUserId, msg.senderId, msg.deletedAt) &&
                                msg.messageType === 'text' && (
                                  <DropdownMenu.Item
                                    onSelect={() => onEdit(msg)}
                                    className="flex items-center gap-2 px-2.5 py-2 rounded-lg text-[var(--text-primary)] hover:bg-[var(--bg-surface)] outline-none cursor-pointer"
                                  >
                                    <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                                    <span>Edit</span>
                                  </DropdownMenu.Item>
                                )}
                              {canDeleteMessage(currentUserId, msg.senderId, msg.deletedAt) && (
                                <>
                                  <DropdownMenu.Separator className="my-1 h-px bg-[var(--border-hairline)]" />
                                  <DropdownMenu.Item
                                    onSelect={() => onDelete(msg)}
                                    className="flex items-center gap-2 px-2.5 py-2 rounded-lg text-[var(--status-danger)] hover:bg-[var(--status-danger)]/10 outline-none cursor-pointer"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                                    <span>Delete</span>
                                  </DropdownMenu.Item>
                                </>
                              )}
                            </DropdownMenu.Content>
                          </DropdownMenu.Portal>
                        </DropdownMenu.Root>

                        {reactionPickerMsgId === msg.id && (
                          <div className="absolute bottom-full mb-1.5 z-30 flex items-center gap-1 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2 py-1 shadow-lg">
                            {QUICK_REACTIONS.map((emoji) => (
                              <button
                                key={emoji}
                                type="button"
                                onClick={() => {
                                  onToggleReaction(msg.id, emoji);
                                  setReactionPickerMsgId(null);
                                }}
                                className="w-7 h-7 rounded-lg hover:bg-[var(--bg-surface)] flex items-center justify-center text-base transition-transform hover:scale-110"
                              >
                                {emoji}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Retry failed message */}
                  {msg.status === 'failed' && (
                    <button
                      type="button"
                      onClick={() => onRetrySend(msg)}
                      className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-[var(--status-danger)] hover:underline"
                    >
                      <RotateCcw className="w-3 h-3" aria-hidden="true" />
                      Failed to send — Retry
                    </button>
                  )}

                  {/* Reactions row */}
                  {msg.reactions.length > 0 && !isDeleted && (
                    <div className="flex flex-wrap gap-1 mt-1">
                      {msg.reactions.map((r) => (
                        <button
                          key={r.emoji}
                          type="button"
                          onClick={() => onToggleReaction(msg.id, r.emoji)}
                          className={`inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-xs border transition-colors ${
                            r.reactedByMe
                              ? 'border-[var(--accent-primary)]/40 bg-[var(--accent-soft)] text-[var(--accent-primary)] font-semibold'
                              : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface)]'
                          }`}
                        >
                          <span>{r.emoji}</span>
                          <span className="font-mono-tabular text-[11px]">{r.count}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </motion.div>
            );
          })
        )}

        {/* Typing indicator inside workspace */}
        <AnimatePresence>
          {typingUsers.length > 0 && (
            <motion.div
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 4 }}
              transition={{ duration: 0.16 }}
              className="flex items-center gap-2 pt-2 text-xs text-[var(--text-muted)]"
            >
              <div className="inline-flex items-center gap-1 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 py-2">
                <span className="w-1.5 h-1.5 rounded-full bg-[var(--text-muted)] animate-bounce [animation-delay:-0.2s]" />
                <span className="w-1.5 h-1.5 rounded-full bg-[var(--text-muted)] animate-bounce [animation-delay:-0.1s]" />
                <span className="w-1.5 h-1.5 rounded-full bg-[var(--text-muted)] animate-bounce" />
              </div>
              <span>{typingUsers.join(', ')} typing…</span>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Scroll to Bottom Floating Action */}
      <AnimatePresence>
        {!isNearBottom && (
          <motion.button
            type="button"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 8 }}
            onClick={() => {
              scrollRef.current?.scrollTo({
                top: scrollRef.current.scrollHeight,
                behavior: 'smooth',
              });
              setUnseenCount(0);
            }}
            aria-label="Jump to latest messages"
            className="absolute bottom-4 right-5 z-20 inline-flex items-center gap-1.5 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3.5 py-2 text-xs font-semibold text-[var(--text-primary)] shadow-md hover:bg-[var(--bg-surface)] transition-colors"
          >
            <ArrowDown className="w-3.5 h-3.5" aria-hidden="true" />
            {unseenCount > 0 ? <span>{unseenCount} new</span> : <span>Latest</span>}
          </motion.button>
        )}
      </AnimatePresence>
    </div>
  );
}
