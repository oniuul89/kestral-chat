# Kestrel — Real-Time Messaging Platform

Kestrel is a web-first real-time messaging platform and installable Progressive Web App (PWA) built with Next.js 15 (App Router), React 19, TypeScript, Tailwind CSS v4, Motion (`motion/react`), Lucide icons, **Firebase Authentication (Google Sign-In)**, and **Cloud Firestore**.

## Key Capabilities

- **Firebase Authentication & Onboarding**: Google Sign-In (`signInWithPopup`) backed by `FirebaseProvider` and guided profile onboarding (`displayName`, `username`, `bio`, avatar upload).
- **Multi-Panel Workspace & Mobile Layout**: Quiet 64px desktop Navigation Rail, Conversation Sidebar (filters: All, Unread, Groups, Direct, Archived; search; pin/mute/archive), Main Chat Workspace, and toggleable Info Drawer, plus a dedicated responsive mobile shell.
- **Cloud Firestore Real-Time Messaging**: Live `onSnapshot` listeners for conversations, messages, reactions, typing indicators, online/offline presence, and delivery/read receipts, secured by hardened `firestore.rules` and `firebase-blueprint.json`.
- **Rich Interactions**: Replies, emoji reactions, message edits, soft deletes, forwarding, copy, message delivery info, image/document attachments (10 MB limit, Firebase ID token authenticated uploads + capability keys), and browser `MediaRecorder` voice notes.
- **Contacts & Group Chats**: Discoverable username directory search, saved contacts, user blocking & reporting, group creation, member management, owner/admin/member RBAC, and group metadata updates.
- **1-to-1 WebRTC Audio & Video Calling**: Real `RTCPeerConnection` media streams signaled via Cloud Firestore `/conversations/{id}/calls` documents with mute, camera toggle, incoming call accept/reject, and call duration tracking.
- **Light & Dark Themes + PWA**: Deliberately art-directed Daylight Paper (`#F7F8FA`) and Obsidian Slate (`#0B0F17`) themes, plus Web App Manifest, Service Worker, offline indicator, and install prompt.

## Quick Start

```bash
npm install
npm run dev
```

Open `http://localhost:3000` and sign in with your Google account.

## Scripts

- `npm run dev` — Starts Next.js on port `3000`.
- `npm run build` — Runs `next build` for production.
- `npm start` — Starts the production server on port `3000`.
- `npm run lint` — Runs ESLint (including `@firebase/eslint-plugin-security-rules` on `firestore.rules`).
- `npm test` — Runs `node:test` unit tests and Firestore rules assertions.
