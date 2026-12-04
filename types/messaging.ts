export type ConversationType = 'direct' | 'group';
export type MemberRole = 'owner' | 'admin' | 'member';
export type MessageType = 'text' | 'image' | 'file' | 'audio' | 'system';
export type MessageDeliveryStatus = 'sending' | 'sent' | 'delivered' | 'read' | 'failed';
export type ThemePreference = 'light' | 'dark' | 'system';

export interface NotificationPreferences {
  inApp: boolean;
  browser: boolean;
  sound: boolean;
  preview: boolean;
}

export interface PrivacyPreferences {
  showOnline: boolean;
  showLastSeen: boolean;
  readReceipts: boolean;
  discoverableByUsername: boolean;
}

export interface UserProfile {
  id: string;
  email: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  bio: string;
  emailVerified: boolean;
  onboardingCompleted: boolean;
  lastSeenAt: string | null;
  createdAt: string;
  isOnline?: boolean;
  isSuspended?: boolean;
}

export interface PublicProfile {
  id: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  bio: string;
  lastSeenAt: string | null;
  isOnline: boolean;
  presenceExpiresAt?: number | null;
  isBlocked?: boolean;
  isContact?: boolean;
}

export interface UserSettings {
  userId: string;
  theme: ThemePreference;
  notificationPreferences: NotificationPreferences;
  privacyPreferences: PrivacyPreferences;
}

export interface AttachmentItem {
  id: string;
  messageId: string | null;
  fileName: string;
  mimeType: string;
  fileSize: number;
  durationMs: number | null;
  url: string;
}

export interface MessageReactionSummary {
  emoji: string;
  count: number;
  reactedByMe: boolean;
  userIds: string[];
}

export interface MessageReceiptItem {
  userId: string;
  displayName: string;
  username: string;
  avatarUrl: string | null;
  deliveredAt: string | null;
  readAt: string | null;
}

export interface ReplyPreview {
  id: string;
  senderId: string;
  senderName: string;
  body: string;
  messageType: MessageType;
  deletedAt: string | null;
}

export interface MessageItem {
  id: string;
  conversationId: string;
  senderId: string;
  senderName: string;
  senderUsername: string;
  senderAvatarUrl: string | null;
  clientMessageId: string;
  messageType: MessageType;
  body: string;
  replyToId: string | null;
  replyTo: ReplyPreview | null;
  forwardedFromId: string | null;
  attachments: AttachmentItem[];
  reactions: MessageReactionSummary[];
  receipts: MessageReceiptItem[];
  status: MessageDeliveryStatus;
  createdAt: string;
  editedAt: string | null;
  deletedAt: string | null;
}

export interface ConversationMemberItem {
  userId: string;
  username: string;
  displayName: string;
  profileDisplayName?: string;
  groupNickname?: string | null;
  avatarUrl: string | null;
  bio: string;
  role: MemberRole;
  joinedAt: string;
  lastReadAt: string | null;
  lastSeenAt: string | null;
  isOnline: boolean;
  presenceExpiresAt?: number | null;
}

export interface ConversationSummary {
  id: string;
  type: ConversationType;
  title: string;
  description: string;
  avatarUrl: string | null;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
  myRole: MemberRole;
  isMuted: boolean;
  isPinned: boolean;
  markedUnread: boolean;
  unreadCount: number;
  lastReadAt: string | null;
  peerUser: PublicProfile | null;
  members: ConversationMemberItem[];
  lastMessage: {
    id: string;
    senderId: string;
    senderName: string;
    messageType: MessageType;
    body: string;
    createdAt: string;
    deletedAt: string | null;
    status: MessageDeliveryStatus;
  } | null;
}

export interface ServerRealtimeEvent {
  type:
    | 'presence:sync'
    | 'presence:update'
    | 'typing:update'
    | 'message:new'
    | 'message:edit'
    | 'message:delete'
    | 'message:reaction'
    | 'receipt:update'
    | 'conversation:updated'
    | 'call:signal'
    | 'pong';
  payload: Record<string, unknown>;
}
