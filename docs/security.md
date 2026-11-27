# Kestrel Security & Privacy

## Honest Security Guarantees (No False E2EE Claims)

Kestrel **does not** implement end-to-end encryption (such as the Signal Protocol). Messages, attachments, and metadata are encrypted **in transit** when served over HTTPS/WSS in production and stored server-side in the database/filesystem so the server can enforce membership checks, search, receipts, and multi-device history sync. Genuine client-side E2EE with key distribution and safety-number verification is intentionally left out rather than inventing a weak custom cryptographic scheme.

## Implemented Controls

### 1. Authentication & Sessions (`lib/security/password.ts`, `lib/security/session.ts`)
- **Password Hashing**: Node `crypto.scryptSync` with random 16-byte per-user salts and constant-time comparison (`crypto.timingSafeEqual`).
- **Session Tokens**: HMAC-SHA256 signed payloads (`kestrel_session` HTTP-only cookie) verified with `timingSafeEqual` and 7-day expiration.
- **Cookie Attributes**: Automatically emits `HttpOnly; Path=/; SameSite=None; Secure; Partitioned` over HTTPS (supporting embedded secure contexts) and `HttpOnly; Path=/; SameSite=Lax` on local HTTP development (`localhost`).
- **CSRF / Origin Protection**: Mutating API endpoints validate same-origin `Origin` headers via `verifySameOriginMutation`.

### 2. Authorization & RBAC (`lib/security/permissions.ts`, `app/api/**`)
- Every protected endpoint resolves the acting user solely from the verified server session cookie/token (`requireAuthUser`) — never from a client-supplied `userId`.
- Conversation reads, message fetches, message sends, attachment downloads, read receipts, and group settings verify active membership in `conversation_members` (returning `403 Forbidden` to non-members).
- Group owner/admin actions (renaming group, editing description, adding/removing members, changing roles) enforce `canManageGroupSettings` / `canRemoveMember` / `canChangeRole`.
- Message editing and deletion enforce sender ownership (`message.senderId === actor.id`).
- User blocks (`user_blocks`) reject direct messaging, presence broadcasting, and WebRTC call signaling between blocked pairs.

### 3. Input Validation, Uploads & Rate Limiting (`lib/validation/schemas.ts`, `lib/security/guards.ts`)
- All request payloads are validated with strict Zod schemas.
- Attachment and avatar uploads enforce a **10 MB** size cap (`MAX_ATTACHMENT_BYTES`), MIME allowlist (`ALLOWED_MIME_TYPES`), sanitized filenames, and path-traversal guards (`resolveSafeStoragePath`).
- Attachment download endpoints (`/api/attachments/:id`) require an authenticated session and conversation membership before streaming files from `.data/uploads`.
- In-memory sliding-window rate limiting (`checkRateLimit`) protects auth endpoints (`signin`, `signup`, `forgot-password`) and message sending.
- Application logs do not print private message bodies.

### 4. WebSocket Security (`server.ts`)
- Validates the HTTP `Origin` header during `upgrade` against the expected host (`403` on mismatch).
- Authenticates every WebSocket upgrade against the signed session token (`401` if invalid/missing).
- Enforces `maxPayload: 64 * 1024` bytes.
- Re-verifies conversation membership on every `typing:start`, `typing:stop`, and `call:signal` frame.

### 5. Supabase Row Level Security (`supabase/migrations/0001_initial_schema.sql`)
- Includes PostgreSQL RLS policies restricting `user_settings`, `contacts`, `user_blocks`, `conversations`, `conversation_members`, `messages`, `message_receipts`, `message_reactions`, and `attachments` to `auth.uid()` and verified conversation members.
