# Kestrel Architecture

## System Overview

Kestrel runs as a unified Node.js server (`server.ts`) hosting both:

1. **Next.js 15 App Router** — Server Components (`app/page.tsx` session & onboarding guard), Client Components (`components/`), and REST API Route Handlers (`app/api/**`).
2. **Authenticated WebSocket Server (`/ws`)** — Built on `ws` attached to the same HTTP server on port `3000`, sharing process state with Next.js API routes via a `globalThis.__kestrelRealtime` event bridge (`lib/realtime/bus.ts`).

This architecture separates **durable state** (written to SQLite / PostgreSQL via `lib/db/queries.ts`) from **ephemeral real-time events** (typing indicators, live presence, WebRTC SDP/ICE signaling, and broadcast notifications of committed database mutations).

## Directory Structure

```text
app/
  api/
    attachments/          # Upload & membership-gated attachment download
    auth/                 # signup, signin, signout, me, verify-email, forgot/reset password
    blocks/               # User block / unblock
    contacts/             # Contact list & add/remove
    conversations/        # List/create conversations, settings, members, messages, read receipts
    health/               # Health check endpoint
    messages/             # Edit, delete, reactions, forward
    profile/              # Profile update & avatar upload/serving
    reports/              # Abuse reporting
    settings/             # Theme, notification, and privacy preferences
    users/search/         # Privacy-aware username discovery
  auth/                   # Sign In, Sign Up, Forgot Password, Reset Password, Verify Email
  onboarding/             # Initial profile completion flow
  manifest.ts             # PWA Web App Manifest
  page.tsx                # Protected workspace entry point
components/
  auth/                   # AuthShell
  brand/                  # Original KestrelLogo SVG mark
  providers/              # ThemeProvider, ToastProvider
  pwa/                    # PWAInstallButton, OfflineIndicator
  ui/                     # UserAvatar
  workspace/              # NavigationRail, ConversationSidebar, ChatHeader, MessageList,
                          # MessageComposer, InfoDrawer, ContactsView, SettingsView,
                          # Modals, CallOverlay, MessagingWorkspace
hooks/
  use-mobile.ts
  usePWAInstall.ts
lib/
  db/                     # sqlite.ts (WAL schema + dev seed), queries.ts (parameterized queries)
  http/                   # api-utils.ts (auth & error helpers)
  messaging/              # formatters.ts, receipts.ts + unit tests
  realtime/               # bus.ts (in-process socket registry bridge)
  security/               # password.ts, session.ts, guards.ts, permissions.ts + unit tests
  validation/             # schemas.ts (Zod) + unit tests
supabase/
  migrations/             # 0001_initial_schema.sql (PostgreSQL + RLS)
  seed.sql                # Optional PostgreSQL seed script
types/
  messaging.ts            # Shared strict TypeScript domain & WebSocket event types
server.ts                 # Unified HTTP + Next.js + /ws WebSocket server
```

## Real-Time Data Flow

1. **Sending a message**:
   - Client generates a `clientMessageId` (UUID) and shows an optimistic `sending` bubble in `MessagingWorkspace`.
   - Client sends `POST /api/conversations/:id/messages` with `{ clientMessageId, messageType, body, replyToId, attachmentIds }`.
   - Server verifies session, membership, and block status (`403` if blocked or non-member), persists the message and initial `message_receipts` rows in a SQLite transaction (enforcing `UNIQUE(conversation_id, client_message_id)` for idempotency), and emits `message:new` via `emitToUsers(...)` to all conversation members currently connected on `/ws`.
   - If the recipient has an active `/ws` socket, `markConversationDeliveredForUser` updates `delivered_at` and broadcasts `receipt:update`.
2. **Read receipts**:
   - When a user opens a conversation (or receives a message while viewing it with window focus), the client calls `POST /api/conversations/:id/read`.
   - Respecting `privacyPreferences.readReceipts`, the server updates `last_read_at` and `message_receipts.read_at` and broadcasts `receipt:update` (`kind: 'read'`) to conversation members.
3. **Ephemeral events (`server.ts`)**:
   - `typing:start` / `typing:stop` -> membership checked -> `typing:update` broadcast to other members.
   - `presence:sync` / `presence:update` -> emitted on `/ws` connect/disconnect if `privacyPreferences.showOnline` and `showLastSeen` permit.
   - `call:signal` -> membership & block checked -> WebRTC offer/answer/ICE/hangup/reject relayed to `targetUserId`.

## WebRTC Calling Architecture

- Signaling uses the authenticated `/ws` channel (`call:signal` events carrying SDP offers, SDP answers, ICE candidates, reject, and hangup).
- Media flows peer-to-peer via browser `RTCPeerConnection` (`components/workspace/CallOverlay.tsx`).
- ICE configuration uses `stun:stun.l.google.com:19302` by default, plus optional TURN credentials from `NEXT_PUBLIC_TURN_URL`, `NEXT_PUBLIC_TURN_USERNAME`, and `NEXT_PUBLIC_TURN_CREDENTIAL`.
- **Limitation**: Without a configured TURN server, calls between peers behind restrictive symmetric NATs or strict corporate firewalls may fail to establish media.
