# COSMIC AI Firestore Security Specification

## 1. Data Invariants
1. A `UserProfile` at `/users/{userId}` can only be read, created, updated, or deleted when `request.auth.uid == userId` and the user has a verified Google email or verified Phone session. `subscriptionTier` must be `'free'` on creation and cannot be self-elevated to `'pro'` from client SDK writes.
2. A `ConversationRecord` at `/users/{userId}/conversations/{conversationId}` must strictly match `userId == request.auth.uid` and `conversationId` in its path, with immutable `createdAt`, `userId`, and `clientCreatedAt`.
3. A `ChatMessage` at `/users/{userId}/conversations/{conversationId}/messages/{messageId}` must verify that the parent `ConversationRecord` exists (`existsAfter` on create, `get` owner check on update) and preserve immutable `sender`, `messageOrder`, and `createdAt`.
4. A `SafetyReport` at `/users/{userId}/safetyReports/{reportId}` is append-only (`update: if false`) and bound to `userId == request.auth.uid` so users can report/block unsafe responses and clear their own account data.

## 2. Adversarial Payloads Blocked
1. Unauthenticated read/write to `/users/{uid}` -> `PERMISSION_DENIED`.
2. Spoofed `uid` or `userId` mismatching `request.auth.uid` -> `PERMISSION_DENIED`.
3. Client-side elevation of `subscriptionTier: "pro"` on create or update -> `PERMISSION_DENIED`.
4. Blanket list query on `/users` -> `PERMISSION_DENIED` (`allow list: if false`).
5. Shadow ghost field injection (`isAdmin: true`, `verified: true`) -> rejected by `hasOnly`.
6. Oversized >128-char or special-character document ID poisoning -> rejected by `isValidId`.
7. Spoofed client timestamp (`createdAt != request.time`) -> rejected.
8. Unverified email account (`email_verified == false` with no `phone_number`) -> rejected.
9. Orphan message write without parent conversation -> rejected by `existsAfter`.
10. Cross-user conversation list or safetyReport read -> rejected by `isOwner(userId)`.
11. Modifying immutable `sender` or `messageOrder` on message update -> rejected.
12. Mutating a `safetyReport` after submission -> `allow update: if false`.
