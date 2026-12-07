# Chorally Firestore Security Specification

## 1. Data Invariants

1. **Public Read-Only Worship, Zero Listing:** Any choir member or churchgoer with a valid room code (`^[A-Z0-9-]+$`, 1–24 chars) can `get` `/rooms/{roomCode}` and query its bounded `/songs` and `/setlists` subcollections. Listing `/rooms` globally is strictly denied.
2. **Write-Only Secret Isolation:** `/rooms/{roomCode}/secrets/pin` stores the salted SHA-256 Director PIN hash and is strictly unreadable (`allow read: if false`) by every client, including room owners and admins. Security rules verify PIN proofs internally via `get()` / `getAfter()`.
3. **Persistent Director PIN Enforcement:** Once `hasDirectorPin == true` on `/rooms/{roomCode}`, no client can push live songs/stanzas/cues or modify songs/setlists unless they hold a verified `/rooms/{roomCode}/directors/{uid}` document whose `pinVersion` matches the room's current `pinVersion`.
4. **Atomic PIN Rotation & Instant Revocation:** Setting, rotating, or clearing a PIN must happen atomically in a single batch updating both `/rooms/{roomCode}` (`hasDirectorPin`, `pinVersion = existing.pinVersion + 1`) and `/rooms/{roomCode}/secrets/pin`. Incrementing `pinVersion` instantaneously invalidates prior director grants.
5. **Verified Identity & Immutability:** All writes require a verified Google user (`request.auth != null && request.auth.token.email_verified == true`). `ownerUid`, `createdAt`, and `roomCode` are strictly immutable after creation, and `createdAt`/`updatedAt`/`grantedAt` must equal `request.time`.

## 2. The "Dirty Dozen" Adversarial Payloads

| # | Attack Vector | Target Path | Expected Result |
| --- | --- | --- | --- |
| 1 | Unauthenticated live song hijack | `UPDATE /rooms/SUNDAY-MASS` (`auth: null`) | `PERMISSION_DENIED` |
| 2 | Unverified email spoofing admin | `UPDATE /rooms/SUNDAY-MASS` (`email: fritzrace@gmail.com, email_verified: false`) | `PERMISSION_DENIED` |
| 3 | Reading secret PIN hash directly | `GET /rooms/SUNDAY-MASS/secrets/pin` | `PERMISSION_DENIED` |
| 4 | Wrong PIN proof to claim director grant | `CREATE /rooms/SUNDAY-MASS/directors/attacker` (`pinProof: wrong_hash`) | `PERMISSION_DENIED` |
| 5 | Unauthorized user pushing live song when PIN is set | `UPDATE /rooms/SUNDAY-MASS` (`liveSongId: 'still'`, no director doc) | `PERMISSION_DENIED` |
| 6 | Stale `pinVersion` director pushing after PIN rotation | `UPDATE /rooms/SUNDAY-MASS` (director `pinVersion: 1`, room `pinVersion: 2`) | `PERMISSION_DENIED` |
| 7 | Shadow field injection on Room update | `UPDATE /rooms/SUNDAY-MASS` (`{ liveStanzaIndex: 1, isAdmin: true }`) | `PERMISSION_DENIED` |
| 8 | Owner hijacking (mutating immutable `ownerUid`) | `UPDATE /rooms/SUNDAY-MASS` (`{ ownerUid: 'attacker' }`) | `PERMISSION_DENIED` |
| 9 | Client-forged timestamp on Room or Song write | `UPDATE /rooms/SUNDAY-MASS` (`updatedAt: clientDate != request.time`) | `PERMISSION_DENIED` |
| 10 | Non-atomic PIN unlock (`hasDirectorPin: false` without deleting `/secrets/pin`) | `UPDATE /rooms/SUNDAY-MASS` (without batch delete of `/secrets/pin`) | `PERMISSION_DENIED` |
| 11 | ID poisoning / resource exhaustion (200-char room ID or 500-char cue) | `CREATE /rooms/AAAA...200` or `liveCueText: 'x'.repeat(200)` | `PERMISSION_DENIED` |
| 12 | Cross-room scraping via unbounded list or room listing | `LIST /rooms` or `LIST /rooms/SUNDAY-MASS/songs` (no limit / limit 500) | `PERMISSION_DENIED` |
