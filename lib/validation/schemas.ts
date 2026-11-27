import { z } from 'zod';

export const usernameRegex = /^[a-z0-9_]{3,24}$/;

export const signUpSchema = z.object({
  email: z.string().trim().email('Enter a valid email address').max(160),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters')
    .max(128, 'Password is too long'),
  displayName: z
    .string()
    .trim()
    .min(2, 'Display name must be at least 2 characters')
    .max(60, 'Display name must be 60 characters or fewer'),
  username: z
    .string()
    .trim()
    .toLowerCase()
    .regex(usernameRegex, 'Username must be 3-24 lowercase letters, numbers, or underscores'),
});

export const signInSchema = z.object({
  email: z.string().trim().email('Enter a valid email address'),
  password: z.string().min(1, 'Password is required').max(128),
});

export const forgotPasswordSchema = z.object({
  email: z.string().trim().email('Enter a valid email address'),
});

export const resetPasswordSchema = z.object({
  token: z.string().trim().min(16, 'Invalid reset token').max(200),
  password: z.string().min(8, 'Password must be at least 8 characters').max(128),
});

export const verifyEmailSchema = z.object({
  code: z.string().trim().min(4, 'Enter the verification code').max(64),
});

export const profileUpdateSchema = z.object({
  displayName: z.string().trim().min(2, 'Name must be at least 2 characters').max(60),
  username: z
    .string()
    .trim()
    .toLowerCase()
    .regex(usernameRegex, 'Username must be 3-24 lowercase letters, numbers, or underscores'),
  bio: z.string().trim().max(240, 'Bio must be 240 characters or fewer').default(''),
  avatarUrl: z
    .string()
    .trim()
    .max(500)
    .nullable()
    .optional()
    .refine(
      (val) => !val || val.startsWith('/api/attachments/') || val.startsWith('/assets/'),
      'Invalid avatar path'
    ),
  onboardingCompleted: z.boolean().optional(),
});

export const settingsUpdateSchema = z.object({
  theme: z.enum(['light', 'dark', 'system']).optional(),
  notificationPreferences: z
    .object({
      inApp: z.boolean(),
      browser: z.boolean(),
      sound: z.boolean(),
      preview: z.boolean(),
    })
    .optional(),
  privacyPreferences: z
    .object({
      showOnline: z.boolean(),
      showLastSeen: z.boolean(),
      readReceipts: z.boolean(),
      discoverableByUsername: z.boolean(),
    })
    .optional(),
});

export const createConversationSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('direct'),
    targetUserId: z.string().uuid('Invalid user identifier'),
  }),
  z.object({
    type: z.literal('group'),
    title: z.string().trim().min(2, 'Group name must be at least 2 characters').max(80),
    description: z.string().trim().max(240).optional().default(''),
    memberIds: z.array(z.string().uuid()).min(1, 'Select at least one participant').max(50),
  }),
]);

export const updateConversationSchema = z.object({
  title: z.string().trim().min(2).max(80).optional(),
  description: z.string().trim().max(240).optional(),
  isMuted: z.boolean().optional(),
  isPinned: z.boolean().optional(),
  markedUnread: z.boolean().optional(),
  clearHistory: z.boolean().optional(),
});

export const sendMessageSchema = z.object({
  clientMessageId: z.string().trim().min(8).max(120),
  messageType: z.enum(['text', 'image', 'file', 'audio']).default('text'),
  body: z.string().max(4000, 'Message cannot exceed 4,000 characters').default(''),
  replyToId: z.string().uuid().nullable().optional(),
  attachmentIds: z.array(z.string().uuid()).max(5).optional().default([]),
}).refine(
  (data) => data.body.trim().length > 0 || data.attachmentIds.length > 0,
  'Message text or attachment is required'
);

export const editMessageSchema = z.object({
  body: z.string().trim().min(1, 'Message cannot be empty').max(4000),
});

export const reactionSchema = z.object({
  emoji: z.string().trim().min(1).max(16),
});

export const forwardMessageSchema = z.object({
  targetConversationIds: z.array(z.string().uuid()).min(1).max(10),
});

export const reportUserSchema = z.object({
  reportedUserId: z.string().uuid().optional(),
  messageId: z.string().uuid().optional(),
  reason: z.enum(['spam', 'harassment', 'impersonation', 'inappropriate_content', 'other']),
  details: z.string().trim().max(500).optional().default(''),
});
