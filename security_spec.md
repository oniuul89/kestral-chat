# Kestrel Firestore Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **PII Isolation**: User email addresses and private notification/privacy settings exist exclusively under `/users/{userId}/private/{docId}`, readable and writable only when `request.auth.uid == userId`. Public `/users/{userId}` documents never contain `email` or credentials.
2. **Master Gate Membership**: Every conversation resource (`/conversations/{conversationId}` and all subcollections: `members`, `messages`, `reactions`, `typing`, `calls`) requires an authoritative membership document at `/conversations/{conversationId}/members/{request.auth.uid}`.
3. **Atomic Conversation Creation**: Creating `/conversations/{conversationId}` requires atomically creating the creator's membership document via `existsAfter(/databases/$(database)/documents/conversations/$(conversationId)/members/$(request.auth.uid))`.
4. **Tiered Group RBAC**: Only `owner` or `admin` members can update group `title`/`description`/`avatarUrl`, add new members, or change roles. An `owner` role cannot be overwritten or removed by a regular `admin` or `member`.
5. **Sender Integrity & Immutability**: Messages require `senderId == request.auth.uid` on creation; only the original author can edit (`body`, `editedAt`) or soft-delete (`body`, `deletedAt`, `editedAt`) their own message; `createdAt`, `senderId`, `conversationId`, and `clientMessageId` are immutable.
6. **Temporal Integrity**: All `createdAt` and `updatedAt` timestamps must match `request.time`.
7. **ID & Boundary Enforcement**: Every document ID path variable must satisfy `^[a-zA-Z0-9_\\-]+$` with length `1..128`. Every string field has strict `.size()` caps matching `firebase-blueprint.json`.
8. **Strict Platform Admin RBAC**: Platform administration (`isBootstrappedAdmin()` / `isAdmin()`) is locked exclusively to verified account `oniuulhasanoni@gmail.com` (`request.auth.token.email_verified == true && request.auth.token.email == 'oniuulhasanoni@gmail.com'`) or entries explicitly created by that bootstrapped admin in `/admins/{uid}`. Regular users cannot self-assign `isSuspended`, read non-discoverable user profiles, list all conversations, read/modify `/reports`, or edit `/adminConfig`.

## 2. The "Dirty Dozen" Adversarial Payloads (Must All Return PERMISSION_DENIED)
1. **Identity Spoofing (Message)**: Member A attempts to create `/conversations/{cid}/messages/{mid}` with `senderId: "userB"`.
2. **Ghost / Shadow Field Injection (Profile)**: User A creates `/users/{A}` including `"isAdmin": true`, `"role": "owner"`, or `"isSuspended": false`.
3. **Unverified Email Bypass**: User with `request.auth.token.email_verified == false` (even spoofing `oniuulhasanoni@gmail.com`) attempts to create a conversation, send a message, or access admin reads/writes.
4. **PII Blanket Read**: User B attempts `get` or `list` on `/users/{A}/private/settings`.
5. **Non-Member Conversation Read**: User C (not in `/conversations/{cid}/members` and not admin) attempts `get` on `/conversations/{cid}`, `list` on `/conversations`, or `list` on `/conversations/{cid}/messages`.
6. **Client-Forged Timestamp**: User A creates a message or admin config with `createdAt` / `updatedAt` != `request.time`.
7. **Member Privilege Escalation**: Regular `member` User B attempts to update `/conversations/{cid}/members/{B}` setting `role: "owner"` or updating `/conversations/{cid}` `title`.
8. **Cross-User Reaction Deletion**: User B attempts to delete User A's reaction at `/conversations/{cid}/reactions/{reactionId}`.
9. **Deleted/Other Message Edit**: User B attempts to edit User A's message `body` at `/conversations/{cid}/messages/{mid}`.
10. **ID Poisoning**: Attacker writes to `/users/{A}/contacts/../../evil` or a 200-character non-matching ID.
11. **Value / Resource Poisoning**: User A submits a message `body` exceeding 4,000 characters or `attachments` array with more than 5 elements.
12. **Admin Escalation & Moderation Bypass**: Non-admin user attempts `create` on `/admins/{uid}`, `update` on `/users/{target}` changing `isSuspended`, `list`/`update` on `/reports`, or `write` on `/adminConfig/platform`.
