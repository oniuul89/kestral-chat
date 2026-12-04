'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { AnimatePresence } from 'motion/react';
import { Megaphone, MessageSquare, Users, X } from 'lucide-react';
import { NavigationRail, type WorkspaceNavTab } from './NavigationRail';
import { ConversationSidebar } from './ConversationSidebar';
import { ChatHeader } from './ChatHeader';
import { MessageList } from './MessageList';
import { MessageComposer } from './MessageComposer';
import { InfoDrawer } from './InfoDrawer';
import { ContactsView } from './ContactsView';
import { SettingsView } from './SettingsView';
import {
  ForwardModal,
  ImageLightboxModal,
  MessageInfoModal,
  NewDirectModal,
  NewGroupModal,
  ReportModal,
} from './Modals';
import { CallOverlay, type ActiveCallSession } from './CallOverlay';
import { OfflineIndicator } from '@/components/pwa/OfflineIndicator';
import { useToast } from '@/components/providers/ToastProvider';
import { useTheme } from '@/components/providers/ThemeProvider';
import { useFirebaseAuth } from '@/components/providers/FirebaseProvider';
import { KestrelLogo } from '@/components/brand/KestrelLogo';
import {
  DEFAULT_PLATFORM_CONFIG,
  subscribePlatformConfig,
} from '@/lib/firebase/admin';
import type { AdminPlatformConfig } from '@/lib/admin/analytics';
import {
  createGroupConversation,
  createOrOpenDirectConversation,
  editMessage,
  ensureContact,
  manageGroupMember,
  markConversationDelivered,
  markConversationRead,
  refreshConversationMembers,
  sendCallSignal,
  sendMessage,
  setTypingIndicator,
  softDeleteMessage,
  submitAbuseReport,
  subscribeActivePeerProfile,
  subscribeBlockIds,
  subscribeContactIds,
  subscribeConversationMessages,
  subscribeIncomingCallSignals,
  subscribeTypingIndicators,
  subscribeUserConversations,
  toggleBlock,
  toggleContact,
  toggleMessageReaction,
  updateConversationPrefs,
  updateGroupMemberNickname,
} from '@/lib/firebase/messaging';
import {
  isUserEffectivelyOnline,
  PRESENCE_ACTIVITY_EVENT,
  shouldEnableTypingIndicators,
  shouldMarkInitialConversationDelivered,
  shouldWriteSharedMemberReceipt,
} from '@/lib/firebase/read-optimization';
import { copyFirestoreAttachmentToConversation } from '@/lib/firebase/attachments';
import {
  buildTabAlertTitle,
  closeDesktopNotificationsByTag,
  DEFAULT_APP_TITLE,
  formatMessageNotificationBody,
  installAudioUnlockListeners,
  playMentionAlertSound,
  playMessageAlertSound,
  shouldShowBackgroundNotification,
  shouldTreatConversationMessageAsNewAlert,
  showDesktopNotification,
  unlockAlertAudio,
} from '@/lib/messaging/alerts';
import { doesMessageMentionUser } from '@/lib/messaging/mentions';
import {
  getLatestIncomingMessageId,
  mergeMessagesWithOptimistic,
  reconcileActiveGroupId,
  resolveVisibleConversation,
  shouldMarkConversationRead,
  type QueuedCallSignal,
} from '@/lib/messaging/realtime';
import { decideIncomingOfferAction } from '@/lib/messaging/call-state';
import {
  clearAutoContactDismissed,
  collectAutoContactCandidatesFromConversations,
  collectAutoContactCandidatesFromMessages,
  collectOutgoingMessageContactTargets,
  loadDismissedAutoContacts,
  markAutoContactDismissed,
  shouldAutoAddContact,
} from '@/lib/messaging/auto-contacts';
import type {
  AttachmentItem,
  ConversationSummary,
  MessageItem,
  MessageType,
  PublicProfile,
  UserProfile,
  UserSettings,
} from '@/types/messaging';

interface MessagingWorkspaceProps {
  initialUser: UserProfile;
  initialSettings: UserSettings;
  initialTab?: string;
}

const DEFAULT_MSG_LIMIT = 25;

export function MessagingWorkspace({
  initialUser,
  initialSettings,
  initialTab,
}: MessagingWorkspaceProps) {
  const router = useRouter();
  const { pushToast } = useToast();
  const { setTheme } = useTheme();
  const {
    signOut,
    signingOut,
    setProfile: setCtxProfile,
    setSettings: setCtxSettings,
  } = useFirebaseAuth();

  const [user, setUser] = useState<UserProfile>(initialUser);
  const [settings, setSettings] = useState<UserSettings>(initialSettings);
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [clearedBeforeByConv, setClearedBeforeByConv] = useState<Record<string, string | null>>({});
  const validTabs: WorkspaceNavTab[] = ['chats', 'contacts', 'groups', 'settings'];
  const [navTab, setNavTab] = useState<WorkspaceNavTab>(
    initialTab && validTabs.includes(initialTab as WorkspaceNavTab)
      ? (initialTab as WorkspaceNavTab)
      : 'chats'
  );
  const [activeInboxConvId, setActiveInboxConvId] = useState<string | null>(null);
  const [activeGroupConvId, setActiveGroupConvId] = useState<string | null>(null);
  const [mobileChatOpen, setMobileChatOpen] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);
  const [openNicknameOnInfo, setOpenNicknameOnInfo] = useState(false);

  const [platformConfig, setPlatformConfig] = useState<AdminPlatformConfig>(
    DEFAULT_PLATFORM_CONFIG
  );
  const [dismissedBannerText, setDismissedBannerText] = useState<string | null>(null);

  const [messagesByConv, setMessagesByConv] = useState<Record<string, MessageItem[]>>({});
  const [optimisticMessagesByConv, setOptimisticMessagesByConv] = useState<
    Record<string, MessageItem[]>
  >({});
  const [failedMessagesByConv, setFailedMessagesByConv] = useState<Record<string, MessageItem[]>>({});
  const [hasMoreByConv, setHasMoreByConv] = useState<Record<string, boolean>>({});
  const [limitByConv, setLimitByConv] = useState<Record<string, number>>({});
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [inChatSearch, setInChatSearch] = useState('');

  const [replyTo, setReplyTo] = useState<MessageItem | null>(null);
  const [editingMessage, setEditingMessage] = useState<MessageItem | null>(null);
  const [forwardTarget, setForwardTarget] = useState<MessageItem | null>(null);
  const [infoMessage, setInfoMessage] = useState<MessageItem | null>(null);
  const [lightboxAtt, setLightboxAtt] = useState<AttachmentItem | null>(null);
  const [reportUserId, setReportUserId] = useState<string | null>(null);

  const [newDirectOpen, setNewDirectOpen] = useState(false);
  const [newGroupOpen, setNewGroupOpen] = useState(false);

  const [typingUsersByConv, setTypingUsersByConv] = useState<Record<string, string[]>>({});
  const [connectionStatus, setConnectionStatus] = useState<
    'connected' | 'connecting' | 'disconnected'
  >('connecting');

  const [contactsLoaded, setContactsLoaded] = useState(false);

  const contactIdsRef = useRef<Set<string>>(new Set());
  const blockedIdsRef = useRef<Set<string>>(new Set());
  const contactsLoadedRef = useRef(false);
  const pendingAutoContactsRef = useRef<Set<string>>(new Set());
  const dismissedAutoContactsRef = useRef<Set<string>>(new Set());
  const activeConvRef = useRef<string | null>(null);
  const settingsRef = useRef<UserSettings>(settings);
  const messagesByConvRef = useRef<Record<string, MessageItem[]>>(messagesByConv);
  const lastSeenMsgIdByConvRef = useRef<Map<string, string>>(new Map());
  const lastMarkedReadMsgIdByConvRef = useRef<Map<string, string>>(new Map());
  const lastMarkedDeliveredMsgIdByConvRef = useRef<Map<string, string>>(new Map());
  const playedMentionSoundIdsRef = useRef<Set<string>>(new Set());
  const initialConvSyncDoneRef = useRef(false);
  const sessionStartedAtRef = useRef<number>(0);
  const pendingSelectConvRef = useRef<{ id: string; type: 'direct' | 'group' } | null>(null);

  const triggerMentionSoundOnce = useCallback((msgId: string) => {
    if (!msgId || playedMentionSoundIdsRef.current.has(msgId)) return false;
    playedMentionSoundIdsRef.current.add(msgId);
    if (playedMentionSoundIdsRef.current.size > 200) {
      const oldest = playedMentionSoundIdsRef.current.values().next().value;
      if (oldest) playedMentionSoundIdsRef.current.delete(oldest);
    }
    playMentionAlertSound();
    return true;
  }, []);

  // WebRTC call state (FIFO signal queue so batched ICE candidates are never dropped)
  const [activeCall, setActiveCall] = useState<ActiveCallSession | null>(null);
  const [incomingCallSignals, setIncomingCallSignals] = useState<QueuedCallSignal[]>([]);
  const [callOverlayStatus, setCallOverlayStatus] = useState<ActiveCallSession['status'] | null>(
    null
  );
  const activeCallRef = useRef<ActiveCallSession | null>(null);
  const callOverlayStatusRef = useRef<ActiveCallSession['status'] | null>(null);
  const pushToastRef = useRef(pushToast);
  const userRef = useRef<UserProfile>(user);
  const conversationsRef = useRef<ConversationSummary[]>(conversations);

  useEffect(() => {
    activeCallRef.current = activeCall;
    callOverlayStatusRef.current = callOverlayStatus;
  }, [activeCall, callOverlayStatus]);

  useEffect(() => {
    pushToastRef.current = pushToast;
  }, [pushToast]);

  useEffect(() => {
    userRef.current = user;
  }, [user]);

  useEffect(() => {
    conversationsRef.current = conversations;
  }, [conversations]);

  useEffect(() => {
    dismissedAutoContactsRef.current = loadDismissedAutoContacts(user.id);
  }, [user.id]);

  const autoSaveContacts = useCallback(
    (candidateIds: string[], options?: { forceOnActiveInteraction?: boolean }) => {
      if (!user.id || candidateIds.length === 0) return;
      const force = Boolean(options?.forceOnActiveInteraction);

      for (const rawId of candidateIds) {
        const targetId = rawId.trim();
        if (!targetId || pendingAutoContactsRef.current.has(targetId)) continue;

        const eligible = shouldAutoAddContact({
          currentUserId: user.id,
          candidateUserId: targetId,
          existingContactIds: contactIdsRef.current,
          blockedUserIds: blockedIdsRef.current,
          dismissedUserIds: dismissedAutoContactsRef.current,
          forceOnActiveInteraction: force,
        });
        if (!eligible) continue;

        if (force && dismissedAutoContactsRef.current.has(targetId)) {
          dismissedAutoContactsRef.current = clearAutoContactDismissed(user.id, targetId);
        }

        pendingAutoContactsRef.current.add(targetId);
        void ensureContact(user.id, targetId)
          .then((added) => {
            if (added) {
              contactIdsRef.current.add(targetId);
              setConversations((prev) =>
                prev.map((c) =>
                  c.peerUser && c.peerUser.id === targetId
                    ? { ...c, peerUser: { ...c.peerUser, isContact: true } }
                    : c
                )
              );
            }
          })
          .finally(() => {
            pendingAutoContactsRef.current.delete(targetId);
          });
      }
    },
    [user.id]
  );

  const autoSaveContactsRef = useRef(autoSaveContacts);
  useEffect(() => {
    autoSaveContactsRef.current = autoSaveContacts;
  }, [autoSaveContacts]);

  // Zero-read client-side clock tick (60s while visible) so stale online badges
  // automatically flip to Offline / Last Seen without a single Firestore read.
  const [presenceNowMs, setPresenceNowMs] = useState<number>(() => Date.now());
  useEffect(() => {
    const tick = () => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        setPresenceNowMs(Date.now());
      }
    };
    const interval = setInterval(tick, 60_000);
    document.addEventListener('visibilitychange', tick);
    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', tick);
    };
  }, []);

  // Keep user marked active in-memory while speaking on an audio call so they don't idle out
  const hasActiveCall = activeCall !== null;
  useEffect(() => {
    if (!hasActiveCall || typeof window === 'undefined') return;
    window.dispatchEvent(new Event(PRESENCE_ACTIVITY_EVENT));
    const timer = setInterval(() => {
      window.dispatchEvent(new Event(PRESENCE_ACTIVITY_EVENT));
    }, 3 * 60 * 1000);
    return () => clearInterval(timer);
  }, [hasActiveCall]);

  const effectiveConversations = useMemo<ConversationSummary[]>(
    () =>
      conversations.map((c) => {
        const peer = c.peerUser
          ? {
              ...c.peerUser,
              isOnline: isUserEffectivelyOnline({
                isOnline: c.peerUser.isOnline,
                lastSeenAt: c.peerUser.lastSeenAt,
                presenceExpiresAt: c.peerUser.presenceExpiresAt,
                nowMs: presenceNowMs,
              }),
            }
          : null;
        const members =
          c.members.length > 0
            ? c.members.map((m) =>
                m.userId === user.id
                  ? m
                  : {
                      ...m,
                      isOnline: isUserEffectivelyOnline({
                        isOnline: m.isOnline,
                        lastSeenAt: m.lastSeenAt,
                        presenceExpiresAt: m.presenceExpiresAt,
                        nowMs: presenceNowMs,
                      }),
                    }
              )
            : c.members;
        return {
          ...c,
          peerUser: peer,
          members,
        };
      }),
    [conversations, presenceNowMs, user.id]
  );

  // Background-tab alert tracking
  const [backgroundUnreadCount, setBackgroundUnreadCount] = useState(0);
  const [latestBgSender, setLatestBgSender] = useState<string | null>(null);
  const activeCallNotifCloseRef = useRef<(() => void) | null>(null);

  const effectiveTab: WorkspaceNavTab = navTab;

  const activeConversation = useMemo(
    () =>
      resolveVisibleConversation({
        conversations: effectiveConversations,
        navTab: effectiveTab,
        activeInboxId: activeInboxConvId,
        activeGroupId: activeGroupConvId,
      }),
    [effectiveConversations, effectiveTab, activeInboxConvId, activeGroupConvId]
  );

  const activeConvId = activeConversation?.id ?? null;

  useEffect(() => {
    activeConvRef.current = activeConvId;
  }, [activeConvId]);

  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  useEffect(() => {
    messagesByConvRef.current = messagesByConv;
  }, [messagesByConv]);

  useEffect(() => {
    setTheme(initialSettings.theme);
  }, [initialSettings.theme, setTheme]);

  // Network online/offline indicator for Firestore sync status
  useEffect(() => {
    const handleOnline = () => setConnectionStatus('connected');
    const handleOffline = () => setConnectionStatus('disconnected');
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // Unlock ringtone & notification sound on first user gesture so audio plays in background tabs
  useEffect(() => {
    return installAudioUnlockListeners();
  }, []);

  // Reset background unread badge whenever user returns to Kestrel
  useEffect(() => {
    const resetBackgroundAlerts = () => {
      if (document.visibilityState === 'visible') {
        setBackgroundUnreadCount(0);
        setLatestBgSender(null);
      }
    };
    resetBackgroundAlerts();
    window.addEventListener('focus', resetBackgroundAlerts);
    document.addEventListener('visibilitychange', resetBackgroundAlerts);
    return () => {
      window.removeEventListener('focus', resetBackgroundAlerts);
      document.removeEventListener('visibilitychange', resetBackgroundAlerts);
    };
  }, []);

  // Focus exact conversation when user clicks an OS desktop notification via Service Worker
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
    const handleSwMessage = (event: MessageEvent) => {
      const data = event.data as {
        type?: string;
        conversationId?: string | null;
        kind?: string;
      } | null;
      if (!data || data.type !== 'KESTREL_NOTIFICATION_CLICK') return;
      setNavTab('chats');
      if (data.conversationId) {
        setActiveInboxConvId(data.conversationId);
        setMobileChatOpen(true);
      }
    };
    navigator.serviceWorker.addEventListener('message', handleSwMessage);
    return () => {
      navigator.serviceWorker.removeEventListener('message', handleSwMessage);
    };
  }, []);

  // Dynamic tab title: flashes during incoming call and shows unread count in background tabs
  const isIncomingCallRinging =
    activeCall?.direction === 'incoming' &&
    (callOverlayStatus ?? activeCall.status) === 'ringing';

  useEffect(() => {
    if (typeof document === 'undefined') return;
    if (isIncomingCallRinging && activeCall) {
      let flashOn = true;
      document.title = buildTabAlertTitle({
        incomingCallName: activeCall.peerName,
        flashOn: true,
      });
      const interval = setInterval(() => {
        flashOn = !flashOn;
        document.title = buildTabAlertTitle({
          incomingCallName: activeCall.peerName,
          flashOn,
        });
      }, 950);
      return () => {
        clearInterval(interval);
        document.title = DEFAULT_APP_TITLE;
      };
    }

    document.title = buildTabAlertTitle({
      backgroundUnreadCount,
      latestSenderName: latestBgSender,
    });
    return () => {
      document.title = DEFAULT_APP_TITLE;
    };
  }, [activeCall, backgroundUnreadCount, isIncomingCallRinging, latestBgSender]);

  // Show urgent OS desktop notification when an incoming call arrives while working in another tab
  useEffect(() => {
    if (!isIncomingCallRinging || !activeCall) {
      if (activeCallNotifCloseRef.current) {
        activeCallNotifCloseRef.current();
        activeCallNotifCloseRef.current = null;
      }
      return;
    }

    const isAwayFromTab =
      typeof document !== 'undefined' &&
      (document.visibilityState !== 'visible' || !document.hasFocus());

    const s = settingsRef.current;
    if (
      isAwayFromTab &&
      s.notificationPreferences.browser &&
      typeof Notification !== 'undefined' &&
      Notification.permission === 'granted'
    ) {
      const closeNotif = showDesktopNotification({
        title: `Incoming audio call — ${activeCall.peerName}`,
        body: 'Click to return to Kestrel and answer the call',
        tag: `kestrel-call-${activeCall.callId}`,
        requireInteraction: true,
        renotify: true,
        silent: false,
        conversationId: activeCall.conversationId,
        kind: 'call',
        onFocus: () => {
          setNavTab('chats');
          setActiveInboxConvId(activeCall.conversationId);
          setMobileChatOpen(true);
        },
      });
      activeCallNotifCloseRef.current = closeNotif;
    }

    const callIdToClear = activeCall.callId;
    return () => {
      if (activeCallNotifCloseRef.current) {
        activeCallNotifCloseRef.current();
        activeCallNotifCloseRef.current = null;
      }
      void closeDesktopNotificationsByTag(`kestrel-call-${callIdToClear}`);
    };
  }, [activeCall, isIncomingCallRinging]);

  // Subscribe to real-time platform config
  useEffect(() => {
    return subscribePlatformConfig((cfg) => {
      setPlatformConfig(cfg);
    });
  }, []);

  // Subscribe to contacts, blocks, and conversations in Firestore
  useEffect(() => {
    sessionStartedAtRef.current = Date.now();
    initialConvSyncDoneRef.current = false;
    lastSeenMsgIdByConvRef.current.clear();
    const unsubContacts = subscribeContactIds(user.id, (nextSet) => {
      contactIdsRef.current = nextSet;
      dismissedAutoContactsRef.current = loadDismissedAutoContacts(user.id);
      contactsLoadedRef.current = true;
      setContactsLoaded(true);
      setConversations((prev) =>
        prev.map((c) =>
          c.peerUser
            ? {
                ...c,
                peerUser: {
                  ...c.peerUser,
                  isContact: nextSet.has(c.peerUser.id),
                },
              }
            : c
        )
      );
    });
    const unsubBlocks = subscribeBlockIds(user.id, (nextSet) => {
      blockedIdsRef.current = nextSet;
    });
    const unsubConvs = subscribeUserConversations(
      user.id,
      contactIdsRef,
      blockedIdsRef,
      ({ conversations: nextConvs, clearedBeforeByConv: nextCleared }) => {
        setConnectionStatus(navigator.onLine ? 'connected' : 'disconnected');
        setConversations(nextConvs);
        setClearedBeforeByConv(nextCleared);

        const pending = pendingSelectConvRef.current;
        if (pending && nextConvs.some((c) => c.id === pending.id)) {
          pendingSelectConvRef.current = null;
          setActiveInboxConvId(pending.id);
          if (pending.type === 'group') {
            setActiveGroupConvId(pending.id);
          }
        } else {
          setActiveInboxConvId((curr) => {
            if (pending && curr === pending.id) return curr;
            if (curr && nextConvs.some((c) => c.id === curr)) return curr;
            return nextConvs[0]?.id ?? null;
          });
          setActiveGroupConvId((curr) => {
            if (pending?.type === 'group' && curr === pending.id) return curr;
            return reconcileActiveGroupId(nextConvs, curr);
          });
        }

        // Notify and mark delivered when new messages arrive in background chats
        for (const c of nextConvs) {
          const lm = c.lastMessage;
          if (!lm) continue;
          const prevLastId = lastSeenMsgIdByConvRef.current.get(c.id);
          lastSeenMsgIdByConvRef.current.set(c.id, lm.id);

          if (!initialConvSyncDoneRef.current) {
            if (
              shouldWriteSharedMemberReceipt(c.type) &&
              shouldMarkInitialConversationDelivered({
                currentUserId: user.id,
                lastMessageSenderId: lm.senderId,
                lastMessageCreatedAt: lm.createdAt,
                lastReadAt: c.lastReadAt,
                unreadCount: c.unreadCount,
              }) &&
              lastMarkedDeliveredMsgIdByConvRef.current.get(c.id) !== lm.id
            ) {
              lastMarkedDeliveredMsgIdByConvRef.current.set(c.id, lm.id);
              void markConversationDelivered(c.id, user.id, c.type);
            }
            continue;
          }

          if (prevLastId !== lm.id && lm.senderId !== user.id) {
            if (
              shouldWriteSharedMemberReceipt(c.type) &&
              lastMarkedDeliveredMsgIdByConvRef.current.get(c.id) !== lm.id
            ) {
              lastMarkedDeliveredMsgIdByConvRef.current.set(c.id, lm.id);
              void markConversationDelivered(c.id, user.id, c.type);
            }
            if (lm.messageType !== 'system') {
              const incomingTargets = [lm.senderId];
              if (c.type === 'direct' && c.peerUser?.id) {
                incomingTargets.push(c.peerUser.id);
              }
              autoSaveContactsRef.current(incomingTargets, { forceOnActiveInteraction: true });
            }

            if (
              !shouldTreatConversationMessageAsNewAlert({
                initialSyncDone: initialConvSyncDoneRef.current,
                previousMessageId: prevLastId,
                currentMessageId: lm.id,
                senderId: lm.senderId,
                currentUserId: user.id,
                messageCreatedAtIso: lm.createdAt,
                sessionStartedAtMs: sessionStartedAtRef.current,
              })
            ) {
              continue;
            }

            const isTabVisible =
              typeof document === 'undefined' || document.visibilityState === 'visible';
            const isWindowFocused =
              typeof document === 'undefined' || document.hasFocus();
            const isAwayFromTab = !isTabVisible || !isWindowFocused;
            const isActiveChat = activeConvRef.current === c.id;
            const s = settingsRef.current;

            const isMentionedInGroup =
              c.type === 'group' &&
              !c.isMuted &&
              lm.messageType !== 'system' &&
              !lm.deletedAt &&
              doesMessageMentionUser(lm.body, userRef.current.username);

            let playedMentionForMsg = false;
            if (isMentionedInGroup && s.notificationPreferences.sound) {
              playedMentionForMsg = triggerMentionSoundOnce(lm.id);
            }

            if (
              shouldShowBackgroundNotification({
                isTabVisible,
                isWindowFocused,
                isActiveConversation: isActiveChat,
                isMuted: c.isMuted,
              })
            ) {
              const notifTitle =
                c.type === 'group'
                  ? isMentionedInGroup
                    ? `${lm.senderName} mentioned you in ${c.title}`
                    : `${lm.senderName} in ${c.title}`
                  : lm.senderName;
              const notifBody = formatMessageNotificationBody({
                messageType: lm.messageType,
                body: lm.body,
                showPreview: s.notificationPreferences.preview,
              });

              if (s.notificationPreferences.sound) {
                if (isMentionedInGroup) {
                  if (!playedMentionForMsg) {
                    triggerMentionSoundOnce(lm.id);
                  }
                } else {
                  playMessageAlertSound();
                }
              }

              if (isAwayFromTab) {
                setBackgroundUnreadCount((n) => n + 1);
                setLatestBgSender(lm.senderName);
              }

              if (
                isAwayFromTab &&
                s.notificationPreferences.browser &&
                typeof Notification !== 'undefined' &&
                Notification.permission === 'granted'
              ) {
                showDesktopNotification({
                  title: notifTitle,
                  body: notifBody,
                  tag: `kestrel-msg-${c.id}`,
                  renotify: true,
                  conversationId: c.id,
                  kind: 'message',
                  onFocus: () => {
                    setNavTab('chats');
                    setActiveInboxConvId(c.id);
                    setMobileChatOpen(true);
                  },
                });
              }
            }
          }
        }
        initialConvSyncDoneRef.current = true;
      }
    );

    return () => {
      unsubContacts();
      unsubBlocks();
      unsubConvs();
    };
  }, [user.id, triggerMentionSoundOnce]);

  // Auto-add peers from existing conversations where messages have been exchanged
  useEffect(() => {
    if (!contactsLoaded || conversations.length === 0) return;
    const candidates = collectAutoContactCandidatesFromConversations({
      currentUserId: user.id,
      conversations,
      existingContactIds: contactIdsRef.current,
      blockedUserIds: blockedIdsRef.current,
      dismissedUserIds: dismissedAutoContactsRef.current,
    });
    if (candidates.length > 0) {
      autoSaveContacts(candidates, { forceOnActiveInteraction: false });
    }
  }, [contactsLoaded, conversations, user.id, autoSaveContacts]);

  const activeConvType: 'direct' | 'group' = activeConversation?.type ?? 'direct';
  const activeClearedBefore = activeConvId ? clearedBeforeByConv[activeConvId] ?? null : null;
  const activeLimit = activeConvId ? limitByConv[activeConvId] ?? DEFAULT_MSG_LIMIT : DEFAULT_MSG_LIMIT;

  // Subscribe to messages, reactions, receipts, and (for direct chats only) typing indicators
  useEffect(() => {
    if (!activeConvId) return;

    let activeMsgsInitialized = false;
    const seenActiveMsgIds = new Set<string>();

    const unsubMsgs = subscribeConversationMessages(
      activeConvId,
      user.id,
      activeClearedBefore,
      activeLimit,
      (msgs, hasMore) => {
        setMessagesByConv((prev) => ({ ...prev, [activeConvId]: msgs }));
        setHasMoreByConv((prev) => ({ ...prev, [activeConvId]: hasMore }));

        if (!activeMsgsInitialized) {
          for (const m of msgs) seenActiveMsgIds.add(m.id);
          activeMsgsInitialized = true;
        } else {
          const activeConvMeta = conversationsRef.current.find((c) => c.id === activeConvId);
          if (
            activeConvMeta &&
            activeConvMeta.type === 'group' &&
            !activeConvMeta.isMuted &&
            settingsRef.current.notificationPreferences.sound
          ) {
            for (const m of msgs) {
              if (seenActiveMsgIds.has(m.id)) continue;
              seenActiveMsgIds.add(m.id);
              if (
                m.senderId !== user.id &&
                m.messageType !== 'system' &&
                !m.deletedAt &&
                doesMessageMentionUser(m.body, userRef.current.username)
              ) {
                triggerMentionSoundOnce(m.id);
              }
            }
          } else {
            for (const m of msgs) seenActiveMsgIds.add(m.id);
          }
        }

        // Guarded read receipt: ONLY write once per newly received incoming message ID
        const latestIncomingId = getLatestIncomingMessageId(msgs, user.id);
        const isVisible =
          typeof document === 'undefined' || document.visibilityState === 'visible';
        if (
          shouldMarkConversationRead({
            latestIncomingMsgId: latestIncomingId,
            lastMarkedMsgId: lastMarkedReadMsgIdByConvRef.current.get(activeConvId),
            isDocumentVisible: isVisible,
          }) &&
          latestIncomingId
        ) {
          lastMarkedReadMsgIdByConvRef.current.set(activeConvId, latestIncomingId);
          void markConversationRead(activeConvId, user.id, activeConvType);
        }
        if (contactsLoadedRef.current && msgs.length > 0) {
          const msgSenders = collectAutoContactCandidatesFromMessages({
            currentUserId: user.id,
            messages: msgs,
            existingContactIds: contactIdsRef.current,
            blockedUserIds: blockedIdsRef.current,
            dismissedUserIds: dismissedAutoContactsRef.current,
          });
          if (msgSenders.length > 0) {
            autoSaveContactsRef.current(msgSenders, { forceOnActiveInteraction: false });
          }
        }
      },
      (liveMembers) => {
        setConversations((prev) =>
          prev.map((c) => {
            if (c.id !== activeConvId) return c;
            const myMember = liveMembers.find((m) => m.userId === user.id);
            return {
              ...c,
              members: liveMembers,
              myRole: myMember?.role || c.myRole,
            };
          })
        );
      },
      activeConvType
    );

    const unsubTyping = shouldEnableTypingIndicators(activeConvType)
      ? subscribeTypingIndicators(activeConvId, user.id, (names) => {
          setTypingUsersByConv((prev) => ({ ...prev, [activeConvId]: names }));
        })
      : () => undefined;

    const handleReturnVisible = () => {
      if (document.visibilityState !== 'visible') return;
      const currentMsgs = messagesByConvRef.current[activeConvId] ?? [];
      const latestIncomingId = getLatestIncomingMessageId(currentMsgs, user.id);
      if (
        shouldMarkConversationRead({
          latestIncomingMsgId: latestIncomingId,
          lastMarkedMsgId: lastMarkedReadMsgIdByConvRef.current.get(activeConvId),
          isDocumentVisible: true,
        }) &&
        latestIncomingId
      ) {
        lastMarkedReadMsgIdByConvRef.current.set(activeConvId, latestIncomingId);
        void markConversationRead(activeConvId, user.id, activeConvType);
      }
    };

    document.addEventListener('visibilitychange', handleReturnVisible);

    return () => {
      unsubMsgs();
      unsubTyping();
      document.removeEventListener('visibilitychange', handleReturnVisible);
    };
  }, [activeConvId, activeConvType, activeClearedBefore, activeLimit, user.id, triggerMentionSoundOnce]);

  // Attach a single live profile listener ONLY for the active direct chat's peer
  // so online/last-seen stays real-time in the open conversation without 120 background listeners.
  const activeDirectPeerId =
    activeConversation?.type === 'direct' ? activeConversation.peerUser?.id ?? null : null;

  useEffect(() => {
    if (!activeDirectPeerId || activeDirectPeerId === user.id) return;
    return subscribeActivePeerProfile(
      activeDirectPeerId,
      (livePeer) => {
        if (!livePeer) {
          // Peer account was deleted — immediately drop their DM from sidebar and close it if open
          const removedIds = conversationsRef.current
            .filter((c) => c.type === 'direct' && c.peerUser?.id === activeDirectPeerId)
            .map((c) => c.id);
          setConversations((prev) =>
            prev.filter((c) => !(c.type === 'direct' && c.peerUser?.id === activeDirectPeerId))
          );
          if (removedIds.length > 0) {
            const removedSet = new Set(removedIds);
            setMessagesByConv((prev) => {
              const copy = { ...prev };
              for (const cid of removedSet) delete copy[cid];
              return copy;
            });
            setActiveInboxConvId((curr) => (curr && removedSet.has(curr) ? null : curr));
          }
          return;
        }
        setConversations((prev) =>
          prev.map((c) => {
            if (c.type !== 'direct' || c.peerUser?.id !== activeDirectPeerId) return c;
            return {
              ...c,
              title: livePeer.displayName || c.title,
              avatarUrl: livePeer.avatarUrl,
              peerUser: {
                ...livePeer,
                isContact: contactIdsRef.current.has(activeDirectPeerId),
                isBlocked: c.peerUser.isBlocked || blockedIdsRef.current.has(activeDirectPeerId),
              },
            };
          })
        );
      },
      {
        isContact: contactIdsRef.current.has(activeDirectPeerId),
        isBlocked: blockedIdsRef.current.has(activeDirectPeerId),
      }
    );
  }, [activeDirectPeerId, user.id]);

  // Single per-user WebRTC call signaling inbox listener (/users/{uid}/incomingCalls)
  // Replaces up to 20 per-conversation listeners with 1 zero-rule-read listener.
  useEffect(() => {
    return subscribeIncomingCallSignals(
      user.id,
      ({ id, conversationId, fromUserId, fromDisplayName, fromAvatarUrl, signal }) => {
        if (signal.kind === 'offer' && signal.sdp) {
          if (fromUserId && fromUserId !== user.id) {
            autoSaveContactsRef.current([fromUserId], { forceOnActiveInteraction: true });
          }
          const incomingCallId =
            typeof signal.callId === 'string' && signal.callId ? signal.callId : id;
          const currentCall = activeCallRef.current;
          const effectiveStatus = callOverlayStatusRef.current ?? currentCall?.status;
          const decision = decideIncomingOfferAction({
            currentUserId: user.id,
            currentCall: currentCall
              ? {
                  callId: currentCall.callId,
                  peerUserId: currentCall.peerUserId,
                  direction: currentCall.direction,
                  status: effectiveStatus ?? currentCall.status,
                }
              : null,
            incomingCallId,
            incomingFromUserId: fromUserId,
            isIceRestart: signal.iceRestart === true,
          });

          if (decision === 'reply-busy') {
            void sendCallSignal(conversationId, userRef.current, fromUserId, {
              kind: 'busy',
              callId: incomingCallId,
              callKind: 'audio',
              reason: 'busy',
            }).catch(() => undefined);
            pushToastRef.current({
              title: `${fromDisplayName} tried to call`,
              description: 'Line busy — you are already on another call',
              tone: 'info',
            });
            return;
          }

          if (decision === 'forward-renegotiate') {
            setIncomingCallSignals((prev) => [
              ...prev.slice(-63),
              {
                id,
                conversationId,
                fromUserId,
                fromDisplayName,
                fromAvatarUrl,
                signal,
                receivedAt: Date.now(),
              },
            ]);
            return;
          }

          if (decision === 'ignore-duplicate' || decision === 'resolve-glare-keep-outgoing') {
            return;
          }

          if (decision === 'resolve-glare-accept' && currentCall) {
            void sendCallSignal(currentCall.conversationId, userRef.current, currentCall.peerUserId, {
              kind: 'hangup',
              callId: currentCall.callId,
              callKind: 'audio',
            }).catch(() => undefined);
          }

          const resolvedCallerAvatar =
            fromAvatarUrl ||
            conversationsRef.current
              .find((c) => c.id === conversationId)
              ?.members.find((m) => m.userId === fromUserId)?.avatarUrl ||
            conversationsRef.current.find((c) => c.peerUser?.id === fromUserId)?.peerUser
              ?.avatarUrl ||
            null;

          const nextSession: ActiveCallSession = {
            callId: incomingCallId,
            conversationId,
            peerUserId: fromUserId,
            peerName: fromDisplayName,
            peerAvatarUrl: resolvedCallerAvatar,
            callKind: 'audio',
            direction: 'incoming',
            status: 'ringing',
            offer: signal.sdp as RTCSessionDescriptionInit,
          };
          activeCallRef.current = nextSession;
          callOverlayStatusRef.current = 'ringing';
          setActiveCall(nextSession);
        } else {
          setIncomingCallSignals((prev) => [
            ...prev.slice(-63),
            {
              id,
              conversationId,
              fromUserId,
              fromDisplayName,
              fromAvatarUrl,
              signal,
              receivedAt: Date.now(),
            },
          ]);
        }
      }
    );
  }, [user.id]);

  const handleConsumeCallSignals = useCallback((consumedIds: string[]) => {
    if (consumedIds.length === 0) return;
    const idSet = new Set(consumedIds);
    setIncomingCallSignals((prev) => prev.filter((item) => !idSet.has(item.id)));
  }, []);

  const myEffectiveNameInActiveChat = useMemo(() => {
    if (activeConversation?.type === 'group') {
      const myMember = activeConversation.members.find((m) => m.userId === user.id);
      if (myMember?.groupNickname) return myMember.groupNickname;
    }
    return user.displayName;
  }, [activeConversation, user.id, user.displayName]);

  const activeMessages = useMemo(() => {
    if (!activeConvId) return [];
    const base = messagesByConv[activeConvId] ?? [];
    const optimistic = optimisticMessagesByConv[activeConvId] ?? [];
    const failed = failedMessagesByConv[activeConvId] ?? [];
    const combined = mergeMessagesWithOptimistic(base, optimistic, failed);

    // Overlay live member profiles (and per-group nicknames) so name/avatar updates reflect immediately
    const liveMemberById = new Map<string, { displayName: string; avatarUrl: string | null }>();
    liveMemberById.set(user.id, {
      displayName: myEffectiveNameInActiveChat,
      avatarUrl: user.avatarUrl,
    });
    if (activeConversation) {
      for (const m of activeConversation.members) {
        if (m.userId !== user.id) {
          liveMemberById.set(m.userId, { displayName: m.displayName, avatarUrl: m.avatarUrl });
        }
      }
      if (activeConversation.peerUser) {
        liveMemberById.set(activeConversation.peerUser.id, {
          displayName: activeConversation.peerUser.displayName,
          avatarUrl: activeConversation.peerUser.avatarUrl,
        });
      }
    }

    const enriched = combined.map((m) => {
      const live = liveMemberById.get(m.senderId);
      if (!live) return m;
      if (live.displayName === m.senderName && live.avatarUrl === m.senderAvatarUrl) {
        return m;
      }
      return {
        ...m,
        senderName: live.displayName,
        senderAvatarUrl: live.avatarUrl,
      };
    });

    if (!inChatSearch.trim()) return enriched;
    const q = inChatSearch.trim().toLowerCase();
    return enriched.filter(
      (m) =>
        m.body.toLowerCase().includes(q) ||
        m.attachments.some((a) => a.fileName.toLowerCase().includes(q))
    );
  }, [
    messagesByConv,
    optimisticMessagesByConv,
    failedMessagesByConv,
    activeConvId,
    activeConversation,
    user.id,
    myEffectiveNameInActiveChat,
    user.avatarUrl,
    inChatSearch,
  ]);

  const totalUnread = useMemo(
    () => conversations.reduce((sum, c) => sum + c.unreadCount, 0),
    [conversations]
  );

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.title =
        totalUnread > 0 ? `(${totalUnread}) Kestrel — Real-Time Messaging` : 'Kestrel — Real-Time Messaging';
    }
  }, [totalUnread]);

  const handleSelectConversation = (id: string) => {
    setReplyTo(null);
    setEditingMessage(null);
    if (effectiveTab === 'groups') {
      setActiveGroupConvId(id);
    } else {
      setActiveInboxConvId(id);
    }
    setInChatSearch('');
    setMobileChatOpen(true);
    const conv = conversations.find((c) => c.id === id);
    if (conv && (conv.unreadCount > 0 || conv.markedUnread)) {
      if (conv.lastMessage && conv.lastMessage.senderId !== user.id) {
        lastMarkedReadMsgIdByConvRef.current.set(id, conv.lastMessage.id);
      }
      void markConversationRead(id, user.id, conv.type);
    }
  };

  const handleSendMessage = async (payload: {
    body: string;
    messageType: MessageType;
    replyToId: string | null;
    attachments: AttachmentItem[];
    existingClientMessageId?: string;
  }) => {
    if (!activeConvId) return;
    const convId = activeConvId;
    const clientMessageId =
      payload.existingClientMessageId ||
      (typeof crypto !== 'undefined' && crypto.randomUUID
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`);

    const currentReply = replyTo;
    setReplyTo(null);
    setFailedMessagesByConv((prev) => ({
      ...prev,
      [convId]: (prev[convId] ?? []).filter((m) => m.clientMessageId !== clientMessageId),
    }));

    const targetConvForSend = conversationsRef.current.find((c) => c.id === convId);
    const effectiveSenderName =
      targetConvForSend?.type === 'group'
        ? targetConvForSend.members.find((m) => m.userId === user.id)?.groupNickname ||
          user.displayName
        : user.displayName;

    const optimisticMsg: MessageItem = {
      id: `opt-${clientMessageId}`,
      conversationId: convId,
      senderId: user.id,
      senderName: effectiveSenderName,
      senderUsername: user.username,
      senderAvatarUrl: user.avatarUrl,
      clientMessageId,
      messageType: payload.messageType,
      body: payload.body,
      replyToId: payload.replyToId,
      replyTo: currentReply
        ? {
            id: currentReply.id,
            senderId: currentReply.senderId,
            senderName: currentReply.senderName,
            body: currentReply.body,
            messageType: currentReply.messageType,
            deletedAt: currentReply.deletedAt,
          }
        : null,
      forwardedFromId: null,
      attachments: payload.attachments,
      reactions: [],
      receipts: [],
      status: 'sending',
      createdAt: new Date().toISOString(),
      editedAt: null,
      deletedAt: null,
    };

    setOptimisticMessagesByConv((prev) => ({
      ...prev,
      [convId]: [...(prev[convId] ?? []), optimisticMsg],
    }));

    try {
      await sendMessage(convId, user, {
        clientMessageId,
        messageType: payload.messageType,
        body: payload.body,
        replyTo: currentReply,
        attachments: payload.attachments,
        senderNameOverride: effectiveSenderName,
      });
      setOptimisticMessagesByConv((prev) => ({
        ...prev,
        [convId]: (prev[convId] ?? []).filter((m) => m.clientMessageId !== clientMessageId),
      }));
      const targetConv = conversationsRef.current.find((c) => c.id === convId);
      const autoTargets = collectOutgoingMessageContactTargets({
        currentUserId: user.id,
        conversation: targetConv,
        recentMessages: messagesByConvRef.current[convId] ?? [],
        existingContactIds: contactIdsRef.current,
        blockedUserIds: blockedIdsRef.current,
      });
      if (autoTargets.length > 0) {
        autoSaveContacts(autoTargets, { forceOnActiveInteraction: true });
      }
    } catch (err) {
      setOptimisticMessagesByConv((prev) => ({
        ...prev,
        [convId]: (prev[convId] ?? []).filter((m) => m.clientMessageId !== clientMessageId),
      }));
      const failedMsg: MessageItem = {
        ...optimisticMsg,
        id: `failed-${clientMessageId}`,
        status: 'failed',
      };
      setFailedMessagesByConv((prev) => ({
        ...prev,
        [convId]: [...(prev[convId] ?? []), failedMsg],
      }));
      pushToast({
        title: 'Message delivery failed',
        description: err instanceof Error ? err.message : 'Check your connection and retry.',
        tone: 'error',
      });
    }
  };

  const handleSaveEdit = async (messageId: string, nextBody: string) => {
    if (!activeConvId) return;
    try {
      await editMessage(activeConvId, messageId, nextBody);
    } catch {
      pushToast({ title: 'Could not edit message', tone: 'error' });
    }
  };

  const handleDeleteMessage = async (msg: MessageItem) => {
    try {
      await softDeleteMessage(msg.conversationId, msg.id);
    } catch {
      pushToast({ title: 'Could not delete message', tone: 'error' });
    }
  };

  const handleToggleReaction = async (messageId: string, emoji: string) => {
    if (!activeConvId) return;
    const msg = activeMessages.find((m) => m.id === messageId);
    const alreadyReacted = Boolean(
      msg?.reactions.find((r) => r.emoji === emoji && r.reactedByMe)
    );
    await toggleMessageReaction(activeConvId, messageId, user.id, emoji, alreadyReacted);
  };

  const handleForwardMessage = async (msg: MessageItem, targetConversationIds: string[]) => {
    try {
      await Promise.all(
        targetConversationIds.map(async (targetCid) => {
          const clonedAttachments =
            msg.attachments.length > 0
              ? await Promise.all(
                  msg.attachments.map((att) =>
                    copyFirestoreAttachmentToConversation(att, targetCid, user.id)
                  )
                )
              : [];
          const targetConv = conversationsRef.current.find((c) => c.id === targetCid);
          const forwardSenderName =
            targetConv?.type === 'group'
              ? targetConv.members.find((m) => m.userId === user.id)?.groupNickname ||
                user.displayName
              : user.displayName;
          return sendMessage(targetCid, user, {
            clientMessageId: crypto.randomUUID(),
            messageType: msg.messageType,
            body: msg.body,
            replyTo: null,
            attachments: clonedAttachments,
            forwardedFromId: msg.id,
            senderNameOverride: forwardSenderName,
          });
        })
      );
      const forwardAutoTargets: string[] = [];
      for (const targetCid of targetConversationIds) {
        const targetConv = conversationsRef.current.find((c) => c.id === targetCid);
        forwardAutoTargets.push(
          ...collectOutgoingMessageContactTargets({
            currentUserId: user.id,
            conversation: targetConv,
            existingContactIds: contactIdsRef.current,
            blockedUserIds: blockedIdsRef.current,
          })
        );
      }
      if (forwardAutoTargets.length > 0) {
        autoSaveContacts(forwardAutoTargets, { forceOnActiveInteraction: true });
      }
      pushToast({ title: 'Message forwarded', tone: 'success' });
    } catch {
      pushToast({ title: 'Could not forward message', tone: 'error' });
    }
  };

  const handleStartDirectChat = async (targetUserId: string) => {
    try {
      const convId = await createOrOpenDirectConversation(user, targetUserId);
      pendingSelectConvRef.current = { id: convId, type: 'direct' };
      setNavTab('chats');
      setReplyTo(null);
      setEditingMessage(null);
      setActiveInboxConvId(convId);
      setMobileChatOpen(true);
    } catch (err) {
      pushToast({
        title: err instanceof Error ? err.message : 'Could not open conversation',
        tone: 'error',
      });
    }
  };

  const handleOpenNewGroup = useCallback(() => {
    if (!platformConfig.allowGroupCreation) {
      pushToast({
        title: 'Group creation is currently paused by the platform administrator.',
        tone: 'error',
      });
      return;
    }
    setNewGroupOpen(true);
  }, [platformConfig.allowGroupCreation, pushToast]);

  const handleCreateGroup = async (payload: {
    title: string;
    description: string;
    memberIds: string[];
    avatarUrl?: string | null;
  }) => {
    if (!platformConfig.allowGroupCreation) {
      const msg = 'Group creation is currently disabled by the administrator.';
      pushToast({ title: msg, tone: 'error' });
      throw new Error(msg);
    }
    try {
      const convId = await createGroupConversation(user, payload);
      pendingSelectConvRef.current = { id: convId, type: 'group' };
      setReplyTo(null);
      setEditingMessage(null);
      setActiveGroupConvId(convId);
      setActiveInboxConvId(convId);
      if (effectiveTab !== 'groups') {
        setNavTab('chats');
      }
      setMobileChatOpen(true);
      pushToast({ title: 'Group created', tone: 'success' });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not create group';
      pushToast({ title: msg, tone: 'error' });
      throw err instanceof Error ? err : new Error(msg);
    }
  };

  const patchConversation = useCallback(
    async (
      convId: string,
      patch: {
        isMuted?: boolean;
        isPinned?: boolean;
        markedUnread?: boolean;
        clearHistory?: boolean;
        title?: string;
        description?: string;
        avatarUrl?: string;
      },
      toastMsg?: string
    ) => {
      try {
        await updateConversationPrefs(convId, user.id, patch);
        if (toastMsg) pushToast({ title: toastMsg, tone: 'info' });
      } catch {
        pushToast({ title: 'Could not update conversation', tone: 'error' });
      }
    },
    [user.id, pushToast]
  );

  const handleSignOut = async () => {
    try {
      await signOut();
    } finally {
      router.replace('/auth/signin');
    }
  };

  const showConversationList = effectiveTab === 'chats' || effectiveTab === 'groups';
  const hasAnyGroups = useMemo(
    () => conversations.some((c) => c.type === 'group'),
    [conversations]
  );
  const recentPeers = useMemo<PublicProfile[]>(
    () =>
      conversations
        .filter((c) => c.type === 'direct' && Boolean(c.peerUser))
        .map((c) => c.peerUser!),
    [conversations]
  );
  const activeBanner = platformConfig.announcementBanner.trim();
  const showBanner = Boolean(activeBanner) && dismissedBannerText !== activeBanner;

  return (
    <div className="h-dvh w-full flex overflow-hidden bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      <NavigationRail
        activeTab={effectiveTab}
        onSelectTab={(t) => {
          if (t !== effectiveTab) {
            setInfoOpen(false);
            setReplyTo(null);
            setEditingMessage(null);
            setInChatSearch('');
          }
          setNavTab(t);
          if (t === 'groups' || t === 'contacts' || t === 'settings') {
            setMobileChatOpen(false);
          }
        }}
        totalUnread={totalUnread}
        currentUser={user}
        hideMobileBar={mobileChatOpen && showConversationList}
      />

      <div className="flex-1 flex flex-col min-w-0 min-h-0">
        {showBanner && (
          <div
            role="status"
            className={`shrink-0 px-4 py-2 border-b border-[var(--border-hairline)] flex items-center justify-between gap-3 text-xs ${
              platformConfig.announcementTone === 'warning'
                ? 'bg-[var(--status-warning)]/12 text-[var(--text-primary)]'
                : 'bg-[var(--accent-soft)] text-[var(--text-primary)]'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              <Megaphone
                className={`w-3.5 h-3.5 shrink-0 ${
                  platformConfig.announcementTone === 'warning'
                    ? 'text-[var(--status-warning)]'
                    : 'text-[var(--accent-primary)]'
                }`}
                aria-hidden="true"
              />
              <span className="font-medium truncate">{activeBanner}</span>
            </div>
            <button
              type="button"
              onClick={() => setDismissedBannerText(activeBanner)}
              aria-label="Dismiss announcement"
              className="p-1 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 text-[var(--text-secondary)] shrink-0"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        )}

        <div className="flex-1 flex min-w-0 min-h-0">
          {effectiveTab === 'contacts' ? (
            <ContactsView
              onStartDirectChat={handleStartDirectChat}
              onNotify={(title, tone = 'info') => pushToast({ title, tone })}
            />
          ) : effectiveTab === 'settings' ? (
            <SettingsView
              key={user.id}
              user={user}
              settings={settings}
              onUserUpdated={(nextUser) => {
                setUser(nextUser);
                setCtxProfile(nextUser);
              }}
              onSettingsUpdated={(nextSettings) => {
                setSettings(nextSettings);
                setCtxSettings(nextSettings);
              }}
              onSignOut={handleSignOut}
              signingOut={signingOut}
              onNotify={(title, tone = 'info') => pushToast({ title, tone })}
            />
          ) : (
            <div className="flex-1 flex min-w-0 min-h-0">
              {/* Conversation List Panel */}
              <div
                className={`${
                  mobileChatOpen ? 'hidden md:flex' : 'flex'
                } w-full md:w-auto h-full min-h-0`}
              >
                <ConversationSidebar
                  conversations={effectiveConversations}
                  activeConversationId={activeConvId}
                  onSelectConversation={handleSelectConversation}
                  navTab={effectiveTab}
                  typingByConversation={typingUsersByConv}
                  currentUserId={user.id}
                  currentUsername={user.username}
                  onOpenNewDirect={() => setNewDirectOpen(true)}
                  onOpenNewGroup={handleOpenNewGroup}
                  connectionStatus={connectionStatus}
                />
              </div>

          {/* Main Chat Workspace */}
          <main
            className={`${
              mobileChatOpen ? 'flex' : 'hidden md:flex'
            } flex-1 flex-col min-w-0 min-h-0 bg-[var(--bg-workspace)]`}
          >
            {activeConversation ? (
              <>
                <ChatHeader
                  conversation={activeConversation}
                  typingUsers={typingUsersByConv[activeConversation.id] ?? []}
                  onBackMobile={() => setMobileChatOpen(false)}
                  onToggleInfo={() => {
                    setOpenNicknameOnInfo(false);
                    setInfoOpen((v) => !v);
                  }}
                  infoOpen={infoOpen}
                  searchQuery={inChatSearch}
                  onSearchChange={setInChatSearch}
                  callDisabled={Boolean(activeCall)}
                  onEditMyGroupName={
                    activeConversation.type === 'group'
                      ? () => {
                          setOpenNicknameOnInfo(true);
                          setInfoOpen(true);
                        }
                      : undefined
                  }
                  onStartCall={() => {
                    unlockAlertAudio();
                    if (!activeConversation.peerUser) return;
                    if (activeCallRef.current) {
                      pushToast({
                        title: 'You are already on a call',
                        tone: 'error',
                      });
                      return;
                    }
                    if (activeConversation.peerUser.isBlocked) {
                      pushToast({
                        title: 'Cannot call while messaging is blocked',
                        tone: 'error',
                      });
                      return;
                    }
                    const callId =
                      typeof crypto !== 'undefined' && crypto.randomUUID
                        ? crypto.randomUUID()
                        : `call-${Date.now()}`;
                    const nextSession: ActiveCallSession = {
                      callId,
                      conversationId: activeConversation.id,
                      peerUserId: activeConversation.peerUser.id,
                      peerName: activeConversation.peerUser.displayName,
                      peerAvatarUrl: activeConversation.peerUser.avatarUrl,
                      callKind: 'audio',
                      direction: 'outgoing',
                      status: 'ringing',
                    };
                    activeCallRef.current = nextSession;
                    callOverlayStatusRef.current = 'ringing';
                    setIncomingCallSignals([]);
                    setActiveCall(nextSession);
                    autoSaveContacts([activeConversation.peerUser.id], {
                      forceOnActiveInteraction: true,
                    });
                  }}
                  onTogglePin={() =>
                    patchConversation(activeConversation.id, {
                      isPinned: !activeConversation.isPinned,
                    })
                  }
                  onToggleMute={() =>
                    patchConversation(activeConversation.id, {
                      isMuted: !activeConversation.isMuted,
                    })
                  }
                  onMarkUnread={() => {
                    void patchConversation(activeConversation.id, { markedUnread: true });
                    setMobileChatOpen(false);
                  }}
                  onClearHistory={() =>
                    patchConversation(
                      activeConversation.id,
                      { clearHistory: true },
                      'Chat history cleared'
                    )
                  }
                />

                <MessageList
                  key={activeConversation.id}
                  conversationId={activeConversation.id}
                  messages={activeMessages}
                  members={activeConversation.members}
                  currentUserId={user.id}
                  currentUsername={user.username}
                  isGroup={activeConversation.type === 'group'}
                  lastReadAt={activeConversation.lastReadAt}
                  hasMore={Boolean(hasMoreByConv[activeConversation.id])}
                  loadingOlder={loadingOlder}
                  loadingInitial={messagesByConv[activeConversation.id] === undefined}
                  typingUsers={typingUsersByConv[activeConversation.id] ?? []}
                  onLoadOlder={async () => {
                    if (loadingOlder) return;
                    setLoadingOlder(true);
                    setLimitByConv((prev) => ({
                      ...prev,
                      [activeConversation.id]: (prev[activeConversation.id] ?? DEFAULT_MSG_LIMIT) + 40,
                    }));
                    setTimeout(() => setLoadingOlder(false), 350);
                  }}
                  onReply={(msg) => {
                    setEditingMessage(null);
                    setReplyTo(msg);
                  }}
                  onEdit={(msg) => {
                    setReplyTo(null);
                    setEditingMessage(msg);
                  }}
                  onDelete={handleDeleteMessage}
                  onForward={(msg) => setForwardTarget(msg)}
                  onShowInfo={(msg) => setInfoMessage(msg)}
                  onToggleReaction={handleToggleReaction}
                  onRetrySend={(msg) =>
                    handleSendMessage({
                      body: msg.body,
                      messageType: msg.messageType,
                      replyToId: msg.replyToId,
                      attachments: msg.attachments,
                      existingClientMessageId: msg.clientMessageId,
                    })
                  }
                  onOpenImage={(att) => setLightboxAtt(att)}
                  onCopyText={(txt) => {
                    navigator.clipboard?.writeText(txt).catch(() => undefined);
                    pushToast({ title: 'Copied to clipboard', tone: 'info' });
                  }}
                />

                <MessageComposer
                  key={`${activeConversation.id}:${editingMessage?.id ?? 'compose'}`}
                  conversationId={activeConversation.id}
                  userId={user.id}
                  isGroup={activeConversation.type === 'group'}
                  members={activeConversation.members}
                  replyTo={replyTo}
                  editingMessage={editingMessage}
                  isBlocked={Boolean(activeConversation.peerUser?.isBlocked)}
                  onCancelReply={() => setReplyTo(null)}
                  onCancelEdit={() => setEditingMessage(null)}
                  onSendMessage={handleSendMessage}
                  onSaveEdit={handleSaveEdit}
                  onTypingSignal={(isTyping) => {
                    if (!shouldEnableTypingIndicators(activeConversation.type)) return;
                    void setTypingIndicator(
                      activeConversation.id,
                      user,
                      isTyping,
                      myEffectiveNameInActiveChat
                    );
                  }}
                  onNotifyError={(msg) => pushToast({ title: msg, tone: 'error' })}
                />
              </>
            ) : effectiveTab === 'groups' ? (
              <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
                <div className="w-14 h-14 rounded-2xl bg-[var(--accent-soft)] text-[var(--accent-primary)] flex items-center justify-center mb-5">
                  <Users className="w-7 h-7" aria-hidden="true" />
                </div>
                <h2 className="font-display text-xl font-bold text-[var(--text-primary)]">
                  {hasAnyGroups ? 'Select a group' : 'No groups yet'}
                </h2>
                <p className="mt-1.5 text-sm text-[var(--text-secondary)] max-w-sm">
                  {hasAnyGroups
                    ? 'Choose a group from the sidebar to open its messages, or create a new group space.'
                    : 'Create a group space to chat and collaborate with multiple people in one place.'}
                </p>
                <div className="mt-5 flex items-center gap-3">
                  <button
                    type="button"
                    onClick={handleOpenNewGroup}
                    className="h-10 px-4 rounded-xl bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-white text-xs font-semibold inline-flex items-center gap-2 transition-colors"
                  >
                    <Users className="w-4 h-4" aria-hidden="true" />
                    Create Group
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
                <KestrelLogo size={48} className="mb-5 opacity-90" />
                <h2 className="font-display text-xl font-bold text-[var(--text-primary)]">
                  Select a conversation
                </h2>
                <p className="mt-1.5 text-sm text-[var(--text-secondary)] max-w-sm">
                  Choose an existing chat from the sidebar or start a new direct message or group space.
                </p>
                <div className="mt-5 flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setNewDirectOpen(true)}
                    className="h-10 px-4 rounded-xl bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-white text-xs font-semibold inline-flex items-center gap-2 transition-colors"
                  >
                    <MessageSquare className="w-4 h-4" aria-hidden="true" />
                    New Message
                  </button>
                  <button
                    type="button"
                    onClick={handleOpenNewGroup}
                    className="h-10 px-4 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-surface)] text-xs font-semibold text-[var(--text-primary)] transition-colors"
                  >
                    New Group
                  </button>
                </div>
              </div>
            )}
          </main>

          {/* Contextual Info Drawer */}
          <AnimatePresence>
            {infoOpen && activeConversation && (
              <InfoDrawer
                key={`${activeConversation.id}:${openNicknameOnInfo ? 'nick' : 'view'}`}
                conversation={activeConversation}
                messages={activeMessages}
                currentUserId={user.id}
                currentUserProfileName={user.displayName}
                initialEditNickname={openNicknameOnInfo}
                onClose={() => {
                  setInfoOpen(false);
                  setOpenNicknameOnInfo(false);
                }}
                onToggleMute={() =>
                  patchConversation(activeConversation.id, {
                    isMuted: !activeConversation.isMuted,
                  })
                }
                onTogglePin={() =>
                  patchConversation(activeConversation.id, {
                    isPinned: !activeConversation.isPinned,
                  })
                }
                onClearHistory={() =>
                  patchConversation(
                    activeConversation.id,
                    { clearHistory: true },
                    'Chat history cleared'
                  )
                }
                onToggleBlock={async (targetUserId, block) => {
                  await toggleBlock(user.id, targetUserId, block);
                  pushToast({ title: block ? 'User blocked' : 'User unblocked', tone: 'info' });
                }}
                onToggleContact={async (targetUserId, add) => {
                  if (add) {
                    dismissedAutoContactsRef.current = clearAutoContactDismissed(
                      user.id,
                      targetUserId
                    );
                  } else {
                    dismissedAutoContactsRef.current = markAutoContactDismissed(
                      user.id,
                      targetUserId
                    );
                  }
                  await toggleContact(user.id, targetUserId, add);
                  pushToast({
                    title: add ? 'Added to contacts' : 'Removed from contacts',
                    tone: 'success',
                  });
                }}
                onOpenReport={(targetUserId) => setReportUserId(targetUserId)}
                onGroupAction={async (payload) => {
                  try {
                    const targetConvId = activeConversation.id;
                    await manageGroupMember(targetConvId, payload);
                    if (payload.action === 'remove' && payload.targetUserId === user.id) {
                      setInfoOpen(false);
                      setOpenNicknameOnInfo(false);
                      setActiveInboxConvId((curr) =>
                        curr === targetConvId ? null : curr
                      );
                      setActiveGroupConvId((curr) =>
                        curr === targetConvId ? null : curr
                      );
                    } else {
                      const refreshed = await refreshConversationMembers(targetConvId, user.id, {
                        force: true,
                      });
                      setConversations((prev) =>
                        prev.map((c) => {
                          if (c.id !== targetConvId) return c;
                          const myMember = refreshed.find((m) => m.userId === user.id);
                          return { ...c, members: refreshed, myRole: myMember?.role || c.myRole };
                        })
                      );
                    }
                  } catch (err) {
                    pushToast({
                      title: err instanceof Error ? err.message : 'Action failed',
                      tone: 'error',
                    });
                  }
                }}
                onUpdateGroupMeta={async (title, description) => {
                  await patchConversation(activeConversation.id, { title, description }, 'Group updated');
                }}
                onUpdateGroupAvatar={async (avatarUrl) => {
                  await patchConversation(
                    activeConversation.id,
                    { avatarUrl },
                    avatarUrl ? 'Group photo updated' : 'Group photo removed'
                  );
                }}
                onUpdateMyGroupNickname={async (nickname) => {
                  const targetConvId = activeConversation.id;
                  const saved = await updateGroupMemberNickname(
                    targetConvId,
                    user.id,
                    nickname
                  );
                  const refreshed = await refreshConversationMembers(targetConvId, user.id, {
                    force: true,
                  });
                  setConversations((prev) =>
                    prev.map((c) =>
                      c.id === targetConvId ? { ...c, members: refreshed } : c
                    )
                  );
                  setOpenNicknameOnInfo(false);
                  pushToast({
                    title: saved
                      ? `Group name changed to "${saved}"`
                      : 'Reset to your profile name',
                    description: 'Your main profile name was not changed.',
                    tone: 'success',
                  });
                }}
                onNotifyError={(msg) => pushToast({ title: msg, tone: 'error' })}
              />
            )}
          </AnimatePresence>
        </div>
          )}
        </div>
      </div>

      {/* Modals & Call Overlay */}
      <NewDirectModal
        open={newDirectOpen}
        conversations={conversations}
        onClose={() => setNewDirectOpen(false)}
        onStartDirect={handleStartDirectChat}
      />
      <NewGroupModal
        open={newGroupOpen}
        onClose={() => setNewGroupOpen(false)}
        onCreateGroup={handleCreateGroup}
        recentPeers={recentPeers}
      />
      <ForwardModal
        message={forwardTarget}
        conversations={conversations}
        onClose={() => setForwardTarget(null)}
        onForward={handleForwardMessage}
      />
      <MessageInfoModal message={infoMessage} onClose={() => setInfoMessage(null)} />
      <ImageLightboxModal attachment={lightboxAtt} onClose={() => setLightboxAtt(null)} />
      <ReportModal
        targetUserId={reportUserId}
        onClose={() => setReportUserId(null)}
        onSubmitReport={async (payload) => {
          await submitAbuseReport(user.id, payload);
          pushToast({ title: 'Report submitted', tone: 'success' });
        }}
      />

      {activeCall && (
        <CallOverlay
          key={activeCall.callId}
          session={activeCall}
          soundEnabled={settings.notificationPreferences.sound}
          onStatusChange={(nextStatus) => {
            callOverlayStatusRef.current = nextStatus;
            setCallOverlayStatus(nextStatus);
          }}
          sendSignal={async (targetUserId, conversationId, signal) => {
            const isCritical = signal.kind === 'offer' || signal.kind === 'answer';
            try {
              await sendCallSignal(conversationId, user, targetUserId, signal);
            } catch (firstErr) {
              if (!isCritical) {
                console.error('[CallOverlay] Non-critical signaling write failed:', firstErr);
                return;
              }
              // Retry once for transient network hiccups before surfacing error to CallOverlay
              await new Promise((resolve) => setTimeout(resolve, 350));
              try {
                await sendCallSignal(conversationId, user, targetUserId, signal);
              } catch (retryErr) {
                console.error('[CallOverlay] Critical signaling write failed:', retryErr);
                throw retryErr;
              }
            }
          }}
          incomingSignals={incomingCallSignals}
          onConsumeSignals={handleConsumeCallSignals}
          onCloseCall={() => {
            const closedCallId = activeCall.callId;
            if (activeCallNotifCloseRef.current) {
              activeCallNotifCloseRef.current();
              activeCallNotifCloseRef.current = null;
            }
            void closeDesktopNotificationsByTag(`kestrel-call-${closedCallId}`);
            activeCallRef.current = null;
            callOverlayStatusRef.current = null;
            setCallOverlayStatus(null);
            setActiveCall(null);
            setIncomingCallSignals((prev) =>
              prev.filter((item) => item.signal.callId !== closedCallId)
            );
          }}
          onNotifyError={(msg) => pushToast({ title: msg, tone: 'error' })}
          onNotifyInfo={(msg) => pushToast({ title: msg, tone: 'info' })}
        />
      )}

      <OfflineIndicator />
    </div>
  );
}
