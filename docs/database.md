# Kestrel Database Design

## Persistence Modes

Kestrel ships with two synchronized relational schemas:

1. **Active Local Runtime (`lib/db/sqlite.ts`)**: Uses `better-sqlite3` in WAL (`journal_mode = WAL`) mode with foreign keys enabled (`PRAGMA foreign_keys = ON`) stored at `.data/kestrel.db` (or `DATABASE_PATH`). This runs immediately with zero external credentials.
2. **PostgreSQL / Supabase Migration (`supabase/migrations/0001_initial_schema.sql` & `supabase/seed.sql`)**: Ready-to-apply DDL with UUID primary keys, JSONB preference columns, indexes, and Row Level Security (`ALTER TABLE ... ENABLE ROW LEVEL SECURITY` + `auth.uid()` policies) for deploying against a hosted Supabase or PostgreSQL instance.

## Core Tables

| Table | Purpose | Key Constraints & Indexes |
| --- | --- | --- |
| `profiles` | User identity, credentials hash, username, display name, avatar, bio, verification & onboarding state | `PRIMARY KEY (id)`, `UNIQUE(email)`, `UNIQUE(username)`, `idx_profiles_username`, `idx_profiles_email` |
| `user_settings` | Theme (`light`/`dark`/`system`), notification & privacy preferences | `user_id` FK -> `profiles(id) ON DELETE CASCADE` |
| `auth_tokens` | Short-lived SHA-256 hashed email verification & password reset tokens | `idx_auth_tokens_user (user_id, token_type)` |
| `contacts` | Explicit user address book entries | `UNIQUE(owner_id, contact_user_id)` |
| `user_blocks` | Asymmetric user block list enforced across DMs, discovery, presence, and calling | `PRIMARY KEY (blocker_id, blocked_id)` |
| `user_reports` | User/message moderation reports | `reporter_id` FK -> `profiles(id)` |
| `conversations` | `direct` and `group` threads | `UNIQUE(direct_pair_key)` guarantees at most one 1:1 thread per user pair; `idx_conversations_updated` |
| `conversation_members` | Membership, RBAC role (`owner`/`admin`/`member`), `last_read_at`, `cleared_before`, mute/pin/archive/unread flags | `UNIQUE(conversation_id, user_id)`, `idx_conv_members_user` |
| `messages` | Durable messages (`text`, `image`, `file`, `audio`, `system`), `reply_to_id`, `forwarded_from_id`, `edited_at`, `deleted_at` | `UNIQUE(conversation_id, client_message_id)` for idempotency; `idx_messages_conv_created (conversation_id, created_at DESC)` |
| `message_receipts` | Per-recipient `delivered_at` and `read_at` timestamps | `UNIQUE(message_id, user_id)`, `idx_receipts_message` |
| `message_reactions` | Emoji reactions per user per message | `UNIQUE(message_id, user_id, emoji)` |
| `attachments` | Uploaded files & voice note metadata (`storage_path`, `mime_type`, `file_size`, `duration_ms`) | `message_id` FK -> `messages(id) ON DELETE CASCADE` |

## Cursor Pagination & Idempotency

- `GET /api/conversations/:id/messages?cursor=<iso>&limit=40` fetches messages strictly older than `cursor` (filtering out rows before the member's `cleared_before` timestamp) using `idx_messages_conv_created` so history loads do not degrade on large threads.
- `POST /api/conversations/:id/messages` requires a client-generated `clientMessageId`. Re-sending the same `clientMessageId` in the same conversation returns the already persisted row rather than creating a duplicate.
