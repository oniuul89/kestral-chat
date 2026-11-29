'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AtSign,
  FileText,
  Loader2,
  Mic,
  Paperclip,
  Send,
  Smile,
  Square,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { UserAvatar } from '@/components/ui/UserAvatar';
import { useTheme } from '@/components/providers/ThemeProvider';
import { formatDuration, formatFileSize } from '@/lib/messaging/formatters';
import { MAX_INLINE_DATA_URL_BYTES } from '@/lib/messaging/attachments';
import { uploadConversationAttachment } from '@/lib/firebase/attachments';
import {
  filterMentionCandidates,
  findActiveMentionTrigger,
  insertMentionAtTrigger,
} from '@/lib/messaging/mentions';
import { shouldSubmitComposerOnKeyDown } from '@/lib/messaging/preferences';
import type {
  AttachmentItem,
  ConversationMemberItem,
  MessageItem,
  MessageType,
} from '@/types/messaging';

const EMOJI_PALETTE = [
  '😀', '😂', '🥹', '😍', '🤔', '🙌', '👍', '👎',
  '❤️', '🔥', '🎉', '✨', '🚀', '👀', '👏', '🙏',
  '💯', '✅', '⚡', '☕', '📌', '📝', '🔒', '👋',
];

interface StagedAttachment {
  localId: string;
  fileName: string;
  fileSize: number;
  mimeType: string;
  progress: number;
  status: 'uploading' | 'ready' | 'error';
  attachment?: AttachmentItem;
  previewUrl?: string;
  error?: string;
}

interface MessageComposerProps {
  conversationId: string;
  userId: string;
  isGroup?: boolean;
  members?: ConversationMemberItem[];
  replyTo: MessageItem | null;
  editingMessage: MessageItem | null;
  isBlocked: boolean;
  onCancelReply: () => void;
  onCancelEdit: () => void;
  onSendMessage: (payload: {
    body: string;
    messageType: MessageType;
    replyToId: string | null;
    attachments: AttachmentItem[];
  }) => Promise<void>;
  onSaveEdit: (messageId: string, nextBody: string) => Promise<void>;
  onTypingSignal: (isTyping: boolean) => void;
  onNotifyError: (msg: string) => void;
}

export function MessageComposer({
  conversationId,
  userId,
  isGroup = false,
  members,
  replyTo,
  editingMessage,
  isBlocked,
  onCancelReply,
  onCancelEdit,
  onSendMessage,
  onSaveEdit,
  onTypingSignal,
  onNotifyError,
}: MessageComposerProps) {
  const { prefs } = useTheme();
  const [text, setText] = useState(() => editingMessage?.body ?? '');
  const [cursorPos, setCursorPos] = useState<number>(() => (editingMessage?.body ?? '').length);
  const [mentionIndex, setMentionIndex] = useState(0);
  const [dismissedMentionAt, setDismissedMentionAt] = useState<number | null>(null);
  const [staged, setStaged] = useState<StagedAttachment[]>([]);
  const [showEmoji, setShowEmoji] = useState(false);
  const [sending, setSending] = useState(false);

  const activeMentionTrigger = useMemo(() => {
    if (!isGroup || !members || members.length === 0) return null;
    const trigger = findActiveMentionTrigger(text, cursorPos);
    if (!trigger) return null;
    if (dismissedMentionAt !== null && trigger.startIndex === dismissedMentionAt) {
      return null;
    }
    return trigger;
  }, [isGroup, members, text, cursorPos, dismissedMentionAt]);

  const mentionCandidates = useMemo(() => {
    if (!activeMentionTrigger || !members) return [];
    return filterMentionCandidates(members, userId, activeMentionTrigger.query);
  }, [activeMentionTrigger, members, userId]);

  const mentionMenuOpen = Boolean(activeMentionTrigger && mentionCandidates.length > 0);
  const safeMentionIndex = mentionMenuOpen
    ? ((mentionIndex % mentionCandidates.length) + mentionCandidates.length) %
      mentionCandidates.length
    : 0;
  const canMentionMembers = Boolean(
    isGroup && members && members.some((m) => m.userId && m.userId !== userId)
  );

  // Voice recording state
  const [recording, setRecording] = useState(false);
  const [recordMs, setRecordMs] = useState(0);
  const [recordedBlob, setRecordedBlob] = useState<{ blob: Blob; durationMs: number; url: string } | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const recordStartRef = useRef<number>(0);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const lastTypingSentRef = useRef<number>(0);
  const isTypingActiveRef = useRef<boolean>(false);
  const typingStopTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (editingMessage) {
      textareaRef.current?.focus();
    }
  }, [editingMessage]);

  useEffect(() => {
    return () => {
      if (typingStopTimerRef.current) clearTimeout(typingStopTimerRef.current);
      if (recordedBlob) {
        URL.revokeObjectURL(recordedBlob.url);
      }
    };
  }, [recordedBlob]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 144)}px`;
  }, [text]);

  const handleTextChange = useCallback(
    (value: string, nextCursor?: number) => {
      setText(value);
      const resolvedCursor = typeof nextCursor === 'number' ? nextCursor : value.length;
      setCursorPos(resolvedCursor);
      setMentionIndex(0);
      if (dismissedMentionAt !== null) {
        const nextTrigger = findActiveMentionTrigger(value, resolvedCursor);
        if (!nextTrigger || nextTrigger.startIndex !== dismissedMentionAt) {
          setDismissedMentionAt(null);
        }
      }
      const now = Date.now();
      if (
        prefs.showTypingToOthers &&
        value.trim().length > 0 &&
        now - lastTypingSentRef.current > 2400
      ) {
        lastTypingSentRef.current = now;
        isTypingActiveRef.current = true;
        onTypingSignal(true);
      }
      if (typingStopTimerRef.current) clearTimeout(typingStopTimerRef.current);
      if (value.trim().length === 0 || !prefs.showTypingToOthers) {
        if (isTypingActiveRef.current) {
          isTypingActiveRef.current = false;
          onTypingSignal(false);
        }
        return;
      }
      typingStopTimerRef.current = setTimeout(() => {
        if (isTypingActiveRef.current) {
          isTypingActiveRef.current = false;
          onTypingSignal(false);
        }
      }, 2800);
    },
    [dismissedMentionAt, onTypingSignal, prefs.showTypingToOthers]
  );

  const handleSelectMention = (username: string) => {
    if (!activeMentionTrigger) return;
    const { nextText, nextCursorPos } = insertMentionAtTrigger(
      text,
      activeMentionTrigger,
      username
    );
    setDismissedMentionAt(null);
    setMentionIndex(0);
    handleTextChange(nextText, nextCursorPos);
    requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (el) {
        el.focus();
        el.setSelectionRange(nextCursorPos, nextCursorPos);
      }
    });
  };

  const handleInsertAtTrigger = () => {
    const el = textareaRef.current;
    const pos = el?.selectionStart ?? text.length;
    const before = text.slice(0, pos);
    const after = text.slice(pos);
    const needsLeadingSpace = before.length > 0 && !/[\s([{"']$/.test(before);
    const insertion = needsLeadingSpace ? ' @' : '@';
    const nextText = `${before}${insertion}${after}`;
    const nextCursorPos = before.length + insertion.length;
    setShowEmoji(false);
    setDismissedMentionAt(null);
    setMentionIndex(0);
    handleTextChange(nextText, nextCursorPos);
    requestAnimationFrame(() => {
      const target = textareaRef.current;
      if (target) {
        target.focus();
        target.setSelectionRange(nextCursorPos, nextCursorPos);
      }
    });
  };

  const uploadFileWithProgress = async (
    file: File,
    localId: string,
    durationMs?: number,
    maxInlineBytes = MAX_INLINE_DATA_URL_BYTES
  ): Promise<AttachmentItem | null> => {
    try {
      const attachment = await uploadConversationAttachment({
        conversationId,
        uploaderId: userId,
        file,
        durationMs: durationMs ?? null,
        maxInlineBytes,
        onProgress: (pct) => {
          setStaged((prev) =>
            prev.map((s) => (s.localId === localId ? { ...s, progress: pct } : s))
          );
        },
      });
      setStaged((prev) =>
        prev.map((s) =>
          s.localId === localId
            ? {
                ...s,
                status: 'ready',
                progress: 100,
                fileSize: attachment.fileSize,
                mimeType: attachment.mimeType,
                attachment,
              }
            : s
        )
      );
      return attachment;
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : 'Failed to upload attachment';
      setStaged((prev) =>
        prev.map((s) =>
          s.localId === localId ? { ...s, status: 'error', error: errMsg } : s
        )
      );
      onNotifyError(errMsg);
      return null;
    }
  };

  const enqueueFiles = (files: File[]) => {
    const remainingSlots = Math.max(0, 5 - staged.length);
    if (remainingSlots === 0) {
      onNotifyError('You can attach up to 5 files per message.');
      return;
    }
    const batch = files.slice(0, remainingSlots);
    const totalCount = staged.length + batch.length;
    const perFileInlineBudget = Math.floor(MAX_INLINE_DATA_URL_BYTES / Math.max(1, totalCount));
    for (const file of batch) {
      const localId = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const previewUrl = file.type.startsWith('image/') ? URL.createObjectURL(file) : undefined;
      setStaged((prev) => [
        ...prev,
        {
          localId,
          fileName: file.name || 'attachment',
          fileSize: file.size,
          mimeType: file.type,
          progress: 5,
          status: 'uploading',
          previewUrl,
        },
      ]);
      void uploadFileWithProgress(file, localId, undefined, perFileInlineBudget);
    }
  };

  const handleFilesSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;
    enqueueFiles(files);
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = Array.from(e.clipboardData?.items || []);
    const pastedFiles = items
      .filter((item) => item.kind === 'file')
      .map((item) => item.getAsFile())
      .filter((f): f is File => f !== null);
    if (pastedFiles.length > 0) {
      e.preventDefault();
      enqueueFiles(pastedFiles);
    }
  };

  const startVoiceRecording = async () => {
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      onNotifyError('Voice recording is not supported in this browser.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const preferredMimes = [
        'audio/mp4;codecs=mp4a.40.2',
        'audio/webm;codecs=opus',
        'audio/webm',
        'audio/ogg;codecs=opus',
        'audio/ogg',
        'audio/mp4',
      ];
      const mimeType = preferredMimes.find((m) => MediaRecorder.isTypeSupported(m)) || '';
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      const chunks: BlobPart[] = [];

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunks.push(ev.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        if (recordTimerRef.current) clearInterval(recordTimerRef.current);
        const finalDuration = Date.now() - recordStartRef.current;
        if (chunks.length > 0 && finalDuration >= 150) {
          const resolvedType = (recorder.mimeType || mimeType || 'audio/webm').split(';')[0];
          const blob = new Blob(chunks, { type: resolvedType });
          setRecordedBlob({
            blob,
            durationMs: finalDuration,
            url: URL.createObjectURL(blob),
          });
        } else {
          onNotifyError('Voice note was too short — hold a bit longer before stopping.');
        }
        setRecording(false);
        setRecordMs(0);
      };

      mediaRecorderRef.current = recorder;
      recordStartRef.current = Date.now();
      setRecordMs(0);
      setRecording(true);
      recorder.start(200);
      recordTimerRef.current = setInterval(() => {
        setRecordMs(Date.now() - recordStartRef.current);
      }, 200);
    } catch {
      onNotifyError('Microphone access was denied or unavailable.');
    }
  };

  const stopVoiceRecording = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
  };

  const cancelVoiceRecording = () => {
    if (recordedBlob) {
      URL.revokeObjectURL(recordedBlob.url);
      setRecordedBlob(null);
    }
    if (recording && mediaRecorderRef.current) {
      mediaRecorderRef.current.ondataavailable = null;
      mediaRecorderRef.current.onstop = () => {
        mediaRecorderRef.current?.stream.getTracks().forEach((t) => t.stop());
      };
      if (mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
      if (recordTimerRef.current) clearInterval(recordTimerRef.current);
      setRecording(false);
      setRecordMs(0);
    }
  };

  const sendRecordedVoiceNote = async () => {
    if (!recordedBlob) return;
    setSending(true);
    try {
      const rawType = (recordedBlob.blob.type || 'audio/webm').split(';')[0].toLowerCase();
      const ext = rawType.includes('ogg')
        ? 'ogg'
        : rawType.includes('mp4') || rawType.includes('m4a')
          ? 'm4a'
          : rawType.includes('wav')
            ? 'wav'
            : 'webm';
      const voiceFile = new File([recordedBlob.blob], `voice-note-${Date.now()}.${ext}`, {
        type: rawType || 'audio/webm',
      });

      const attachment = await uploadConversationAttachment({
        conversationId,
        uploaderId: userId,
        file: voiceFile,
        durationMs: recordedBlob.durationMs,
      });

      await onSendMessage({
        body: '',
        messageType: 'audio',
        replyToId: replyTo?.id ?? null,
        attachments: [attachment],
      });
      URL.revokeObjectURL(recordedBlob.url);
      setRecordedBlob(null);
    } catch (err) {
      onNotifyError(
        err instanceof Error ? err.message : 'Unable to send voice note'
      );
    } finally {
      setSending(false);
    }
  };

  const handleSubmit = async () => {
    if (isBlocked || sending) return;
    if (editingMessage) {
      if (!text.trim()) return;
      setSending(true);
      try {
        await onSaveEdit(editingMessage.id, text.trim());
        setText('');
        onCancelEdit();
      } finally {
        setSending(false);
      }
      return;
    }

    const readyAttachments = staged
      .filter((s) => s.status === 'ready' && s.attachment)
      .map((s) => s.attachment!);
    const stillUploading = staged.some((s) => s.status === 'uploading');
    if (stillUploading) {
      onNotifyError('Please wait for attachments to finish uploading.');
      return;
    }
    const failedAttachments = staged.filter((s) => s.status === 'error');
    if (failedAttachments.length > 0 && readyAttachments.length === 0 && !text.trim()) {
      onNotifyError(
        failedAttachments[0]?.error || 'Attachment failed to upload. Remove it and try again.'
      );
      return;
    }

    const trimmed = text.trim();
    if (!trimmed && readyAttachments.length === 0) return;

    const firstMime = readyAttachments[0]?.mimeType;
    const messageType: MessageType = firstMime
      ? firstMime.startsWith('image/')
        ? 'image'
        : firstMime.startsWith('audio/')
          ? 'audio'
          : 'file'
      : 'text';

    const replyId = replyTo?.id ?? null;
    if (typingStopTimerRef.current) {
      clearTimeout(typingStopTimerRef.current);
      typingStopTimerRef.current = null;
    }

    setText('');
    setCursorPos(0);
    setDismissedMentionAt(null);
    setMentionIndex(0);
    setStaged([]);
    setShowEmoji(false);
    textareaRef.current?.focus();

    // Dispatch message write FIRST (never queue typing-stop ahead of the message write)
    const sendPromise = onSendMessage({
      body: trimmed,
      messageType,
      replyToId: replyId,
      attachments: readyAttachments,
    });

    if (isTypingActiveRef.current) {
      isTypingActiveRef.current = false;
      queueMicrotask(() => onTypingSignal(false));
    }

    void sendPromise;
  };

  if (isBlocked) {
    return (
      <div className="shrink-0 border-t border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-4 py-3 text-center text-xs text-[var(--text-muted)]">
        You cannot send messages in this conversation while a block is active.
      </div>
    );
  }

  return (
    <div className="shrink-0 border-t border-[var(--border-hairline)] bg-[var(--bg-workspace)] px-3 sm:px-5 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
      {/* Reply or Edit Banner */}
      <AnimatePresence>
        {(replyTo || editingMessage) && (
          <motion.div
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 4 }}
            className="mb-2.5 flex items-center justify-between gap-3 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-xs"
          >
            <div className="min-w-0">
              <p className="font-semibold text-[var(--accent-primary)]">
                {editingMessage
                  ? 'Editing message'
                  : `Replying to ${replyTo?.senderName}`}
              </p>
              <p className="text-[var(--text-secondary)] truncate">
                {editingMessage
                  ? editingMessage.body
                  : replyTo?.body || `[${replyTo?.messageType}]`}
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                if (editingMessage) {
                  setText('');
                  onCancelEdit();
                } else {
                  onCancelReply();
                }
              }}
              aria-label="Cancel reply or edit"
              className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface)]"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Staged Attachments Preview */}
      {staged.length > 0 && (
        <div className="mb-2.5 flex flex-wrap gap-2">
          {staged.map((item) => (
            <div
              key={item.localId}
              className={`relative flex items-center gap-2 rounded-xl border px-2.5 py-2 text-xs max-w-[260px] ${
                item.status === 'error'
                  ? 'border-[var(--status-danger)]/50 bg-[var(--status-danger)]/5'
                  : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)]'
              }`}
            >
              {item.previewUrl ? (
                <img
                  src={item.previewUrl}
                  alt={item.fileName}
                  className="w-9 h-9 rounded-lg object-cover shrink-0"
                />
              ) : (
                <FileText className="w-4 h-4 text-[var(--accent-primary)] shrink-0" aria-hidden="true" />
              )}
              <div className="min-w-0 flex-1">
                <p className="font-medium text-[var(--text-primary)] truncate">{item.fileName}</p>
                <p
                  className={`font-mono-tabular text-[10px] truncate ${
                    item.status === 'error'
                      ? 'text-[var(--status-danger)]'
                      : 'text-[var(--text-muted)]'
                  }`}
                >
                  {item.status === 'uploading'
                    ? `Uploading ${item.progress}%`
                    : item.status === 'error'
                      ? item.error
                      : formatFileSize(item.fileSize)}
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  setStaged((prev) => prev.filter((s) => s.localId !== item.localId))
                }
                aria-label={`Remove ${item.fileName}`}
                className="p-1 rounded-md text-[var(--text-muted)] hover:text-[var(--status-danger)]"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Voice Recording / Preview Bar */}
      {recording || recordedBlob ? (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5">
          {recording ? (
            <>
              <div className="flex items-center gap-2.5 text-sm">
                <span className="w-2.5 h-2.5 rounded-full bg-[var(--status-danger)] animate-pulse" />
                <span className="font-medium text-[var(--text-primary)]">Recording voice note</span>
                <span className="font-mono-tabular text-xs text-[var(--text-secondary)]">
                  {formatDuration(recordMs)}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={cancelVoiceRecording}
                  aria-label="Cancel voice recording"
                  className="w-10 h-10 rounded-lg flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--status-danger)] hover:bg-[var(--bg-surface)]"
                >
                  <Trash2 className="w-4 h-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={stopVoiceRecording}
                  aria-label="Stop recording"
                  className="px-3.5 h-10 rounded-lg bg-[var(--accent-primary)] text-white text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  <Square className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                  Stop
                </button>
              </div>
            </>
          ) : (
            recordedBlob && (
              <>
                <audio controls src={recordedBlob.url} className="h-9 flex-1 max-w-sm" />
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={cancelVoiceRecording}
                    aria-label="Discard voice note"
                    className="w-10 h-10 rounded-lg flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--status-danger)] hover:bg-[var(--bg-surface)]"
                  >
                    <Trash2 className="w-4 h-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={sendRecordedVoiceNote}
                    disabled={sending}
                    className="px-4 h-10 rounded-lg bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-white text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    {sending ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <Send className="w-3.5 h-3.5" aria-hidden="true" />
                    )}
                    Send
                  </button>
                </div>
              </>
            )
          )}
        </div>
      ) : (
        <div className="relative flex items-end gap-2">
          {/* Group @mention Autocomplete Popover */}
          <AnimatePresence>
            {mentionMenuOpen && (
              <motion.div
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 6 }}
                transition={{ duration: 0.14, ease: [0.16, 1, 0.3, 1] }}
                role="listbox"
                aria-label="Mention group member"
                data-testid="mention-picker"
                className="absolute bottom-full left-0 right-0 sm:right-auto sm:w-80 mb-2 z-30 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] shadow-xl overflow-hidden"
              >
                <div className="px-3 py-1.5 border-b border-[var(--border-hairline)] flex items-center justify-between text-[11px] font-medium text-[var(--text-muted)]">
                  <span>Mention member</span>
                  <span className="font-mono-tabular opacity-80">↑↓ · Enter</span>
                </div>
                <div className="max-h-60 overflow-y-auto p-1">
                  {mentionCandidates.map((cand, idx) => {
                    const isHighlighted = idx === safeMentionIndex;
                    return (
                      <button
                        key={cand.id}
                        type="button"
                        role="option"
                        aria-selected={isHighlighted}
                        onMouseEnter={() => setMentionIndex(idx)}
                        onMouseDown={(e) => {
                          e.preventDefault();
                          handleSelectMention(cand.username);
                        }}
                        className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-left transition-colors ${
                          isHighlighted
                            ? 'bg-[var(--accent-soft)] text-[var(--text-primary)]'
                            : 'hover:bg-[var(--bg-surface)] text-[var(--text-primary)]'
                        }`}
                      >
                        {cand.isEveryone ? (
                          <div className="w-8 h-8 rounded-full bg-[var(--accent-primary)]/15 text-[var(--accent-primary)] flex items-center justify-center shrink-0">
                            <Users className="w-4 h-4" aria-hidden="true" />
                          </div>
                        ) : (
                          <UserAvatar
                            name={cand.displayName}
                            avatarUrl={cand.avatarUrl}
                            size="sm"
                            isOnline={cand.isOnline}
                          />
                        )}
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-semibold truncate">{cand.displayName}</p>
                          <p className="text-[11px] text-[var(--text-muted)] truncate">
                            @{cand.username}
                          </p>
                        </div>
                        {isHighlighted && (
                          <span className="text-[10px] font-semibold text-[var(--accent-primary)] shrink-0">
                            Tag
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          <input
            ref={fileInputRef}
            type="file"
            multiple
            onChange={handleFilesSelected}
            className="hidden"
          />

          <div className="flex items-center gap-0.5 pb-0.5">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              aria-label="Attach file or image"
              title="Attach image, audio, or file"
              className="w-10 h-10 rounded-xl flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface)] transition-colors"
            >
              <Paperclip className="w-[18px] h-[18px]" aria-hidden="true" />
            </button>

            {canMentionMembers && (
              <button
                type="button"
                onClick={handleInsertAtTrigger}
                aria-label="Mention a group member"
                title="Mention member (@username)"
                data-testid="mention-trigger-btn"
                className={`w-10 h-10 rounded-xl flex items-center justify-center transition-colors ${
                  mentionMenuOpen
                    ? 'bg-[var(--accent-soft)] text-[var(--accent-primary)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface)]'
                }`}
              >
                <AtSign className="w-[18px] h-[18px]" aria-hidden="true" />
              </button>
            )}

            <div className="relative">
              <button
                type="button"
                onClick={() => setShowEmoji((v) => !v)}
                aria-label="Open emoji picker"
                aria-expanded={showEmoji}
                title="Emoji"
                className="w-10 h-10 rounded-xl flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface)] transition-colors"
              >
                <Smile className="w-[18px] h-[18px]" aria-hidden="true" />
              </button>

              {showEmoji && (
                <div className="absolute bottom-12 left-0 z-30 w-64 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] p-2.5 shadow-xl grid grid-cols-8 gap-1">
                  {EMOJI_PALETTE.map((em) => (
                    <button
                      key={em}
                      type="button"
                      onClick={() => {
                        handleTextChange(text + em);
                        setShowEmoji(false);
                        textareaRef.current?.focus();
                      }}
                      className="w-7 h-7 rounded-lg hover:bg-[var(--bg-surface)] flex items-center justify-center text-base"
                    >
                      {em}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          <textarea
            ref={textareaRef}
            rows={1}
            maxLength={4000}
            value={text}
            onChange={(e) =>
              handleTextChange(e.target.value, e.target.selectionStart ?? e.target.value.length)
            }
            onClick={(e) => setCursorPos(e.currentTarget.selectionStart ?? text.length)}
            onKeyUp={(e) => setCursorPos(e.currentTarget.selectionStart ?? text.length)}
            onPaste={handlePaste}
            onKeyDown={(e) => {
              if (mentionMenuOpen) {
                if (e.key === 'ArrowDown') {
                  e.preventDefault();
                  setMentionIndex((i) => (i + 1) % mentionCandidates.length);
                  return;
                }
                if (e.key === 'ArrowUp') {
                  e.preventDefault();
                  setMentionIndex(
                    (i) => (i - 1 + mentionCandidates.length) % mentionCandidates.length
                  );
                  return;
                }
                if (e.key === 'Enter' || e.key === 'Tab') {
                  e.preventDefault();
                  const chosen = mentionCandidates[safeMentionIndex];
                  if (chosen) handleSelectMention(chosen.username);
                  return;
                }
                if (e.key === 'Escape') {
                  e.preventDefault();
                  if (activeMentionTrigger) {
                    setDismissedMentionAt(activeMentionTrigger.startIndex);
                  }
                  return;
                }
              }
              if (shouldSubmitComposerOnKeyDown(e, prefs.sendKey)) {
                e.preventDefault();
                void handleSubmit();
              }
            }}
            placeholder={
              prefs.sendKey === 'mod-enter'
                ? isGroup
                  ? 'Write a message… (Ctrl+Enter to send · @ to mention)'
                  : 'Write a message… (Ctrl+Enter to send)'
                : isGroup
                  ? 'Write a message… Type @ to mention'
                  : 'Write a message…'
            }
            aria-label="Message input"
            className="flex-1 min-h-[42px] max-h-[144px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)]/40 focus:border-[var(--accent-primary)] resize-none leading-snug"
          />

          {text.trim().length > 0 || staged.length > 0 || editingMessage ? (
            <motion.button
              type="button"
              whileTap={{ scale: 0.94 }}
              onClick={handleSubmit}
              disabled={sending}
              aria-label={editingMessage ? 'Save edited message' : 'Send message'}
              className="w-11 h-11 rounded-xl bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-white flex items-center justify-center shrink-0 transition-colors disabled:opacity-60"
            >
              {sending ? (
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
              ) : (
                <Send className="w-4 h-4" aria-hidden="true" />
              )}
            </motion.button>
          ) : (
            <button
              type="button"
              onClick={startVoiceRecording}
              aria-label="Record voice message"
              title="Record voice note"
              className="w-11 h-11 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] flex items-center justify-center shrink-0 transition-colors"
            >
              <Mic className="w-[18px] h-[18px]" aria-hidden="true" />
            </button>
          )}
        </div>
      )}
    </div>
  );
}
