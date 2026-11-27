# Kestrel Setup & Deployment Guide

## Prerequisites

- Node.js `20+` (verified on Node `v22`)
- `npm`

## 1. Local Development Setup

```bash
# Install dependencies
npm install

# Optional: copy environment template and customize secrets
cp .env.example .env.local

# Start Next.js + WebSocket server on http://localhost:3000
npm run dev
```

On startup, `server.ts` initializes `.data/kestrel.db` (SQLite WAL) and, when `NODE_ENV !== 'production'`, seeds three demo accounts:
- `alex@kestrel.app` (`alex_mercer`) — password `Password123!`
- `maya@kestrel.app` (`maya_lin`) — password `Password123!`
- `liam@kestrel.app` (`liam_chen`) — password `Password123!`

## 2. Environment Variables (`.env.example`)

| Variable | Required | Description |
| --- | --- | --- |
| `APP_URL` | Recommended | Public base URL of the deployment (e.g. `https://chat.example.com`). |
| `SESSION_SECRET` | Production Required | At least 32 random hex/base64 characters for signing `kestrel_session` cookies. In local dev, an ephemeral secret is generated if unset. |
| `DATABASE_PATH` | Optional | Custom filesystem path for SQLite database (defaults to `.data/kestrel.db`; uploads stored in sibling `uploads/` directory). |
| `SEED_DEMO_ACCOUNTS` | Optional | Set `"true"` only if you intentionally want demo accounts seeded outside dev. |
| `NEXT_PUBLIC_TURN_URL` | Optional | TURN server URL (e.g. `turn:turn.example.com:3478`) for WebRTC calls behind symmetric NATs. |
| `NEXT_PUBLIC_TURN_USERNAME` | Optional | TURN username. |
| `NEXT_PUBLIC_TURN_CREDENTIAL` | Optional | TURN credential/password. |
| `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_ANON_KEY` / `SUPABASE_SERVICE_ROLE_KEY` | Optional | Reference variables if migrating persistence/auth to hosted Supabase using `supabase/migrations/0001_initial_schema.sql`. |

## 3. Supabase / PostgreSQL Migration Instructions

If you want to provision a cloud PostgreSQL database using the included schema:

1. Create a Supabase project or PostgreSQL 15+ database.
2. Apply `supabase/migrations/0001_initial_schema.sql` via the Supabase CLI (`supabase db push`) or `psql`:
   ```bash
   psql "$DATABASE_URL" -f supabase/migrations/0001_initial_schema.sql
   ```
3. Optionally load sample seed data in staging:
   ```bash
   psql "$DATABASE_URL" -f supabase/seed.sql
   ```
4. Configure Storage bucket `attachments` (private) with signed URL policies matching conversation membership, and enable Supabase Realtime if replacing the custom `server.ts` `/ws` hub.

## 4. Testing Two-User Real-Time Messaging

1. Start the server (`npm run dev`).
2. Open Browser Window A (`http://localhost:3000/auth/signin`) and sign in as `alex@kestrel.app` (`Password123!`).
3. Open an Incognito / second browser profile at `http://localhost:3000/auth/signin` and sign in as `maya@kestrel.app` (`Password123!`).
4. Open the **Maya Lin** / **Alex Mercer** direct conversation in both windows.
5. Verify typing indicators, instant message delivery without refresh, read receipts (`CheckCheck`), offline status on tab close, and history persistence after reload.

## 5. Automated Checks

```bash
# Run pure-logic & security unit tests
npm test

# Lint codebase
npm run lint

# Build production bundle
npm run build
```

## 6. Production Deployment

Because Kestrel uses a custom Node.js HTTP + WebSocket server (`server.ts`) and local SQLite/filesystem storage by default:

- Deploy to a persistent Node.js container host (such as Cloud Run with persistent volume or a VPS/Render/Fly.io instance) rather than stateless serverless functions that do not support long-lived `/ws` upgrades.
- Terminate TLS at a reverse proxy/load balancer that forwards `Upgrade: websocket`, `Connection: Upgrade`, `X-Forwarded-Proto: https`, and `X-Forwarded-Host` headers.
- Set `SESSION_SECRET` to a strong persistent secret and `NODE_ENV=production`.
- Run:
  ```bash
  npm ci
  npm run build
  npm start
  ```
