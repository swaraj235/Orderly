# ADR-005: Authentication Strategy — JWT + Database-Backed Refresh Sessions

**Status:** Accepted  
**Date:** 2026-07-08  
**Deciders:** Swaraj (lead engineer)

---

## Context

Orderly has two categories of principals that need authentication:

1. **Staff users** (WAITER, KITCHEN, MANAGER) — Email/password login, persistent sessions across shifts, revocable accounts.
2. **Guest customers** — Anonymous, session-scoped, no account required. Must be able to join, order, and leave without signing up.

## Decision

### Staff Authentication: JWT Access Tokens + Database-Backed Refresh Sessions

**Access token:**
- JWT signed with `HS256` and a secret from environment variables.
- Expiry: 15 minutes.
- Claims: `sub` (StaffUser.id), `role`, `restaurantId`, `aud: "orderly-staff"`.
- Sent in `Authorization: Bearer` header on every API request.
- Short-lived to limit the window of use if intercepted.

**Refresh token:**
- Cryptographically random opaque token (32 bytes, base64url-encoded).
- Stored in an `httpOnly`, `SameSite=Strict`, `Secure` cookie — inaccessible to JavaScript and only transmitted over HTTPS.
- Expiry: 7 days.
- **Not stored raw in the database.** A `StaffRefreshSession` record stores a SHA-256 hash of the token along with expiry and revocation metadata.
- **This system is not purely stateless.** Every refresh token use requires a database lookup to validate the hash, check expiry, and verify the record has not been revoked. This is an intentional design choice: it allows immediate revocation of refresh tokens on account deactivation or logout.
- Token rotation: each use of a refresh token creates a new `StaffRefreshSession` record and revokes the old one. Reuse of an already-rotated token indicates a possible compromise; the server revokes the entire session lineage.

**Why not purely stateless JWT for everything?**
A stateless refresh token (a long-lived JWT) cannot be revoked without a distributed deny-list (which requires infrastructure like Redis). For MVP, we want staff account deactivation to take effect within seconds, not 7 days. Database-backed refresh sessions solve this at the cost of one extra query per refresh request — a trade-off worth making.

**Password handling:**
- bcrypt, minimum cost factor 12.
- `must_change_password` flag enforces password change on first login.
- Password reset: MANAGER sets a temporary password and the flag; no email flow in MVP.

### Guest Authentication: Session-Scoped JWT

**Guest token:**
- JWT signed with the same server secret.
- Expiry: 12 hours (covers a typical dining session).
- Claims: `sub` (GuestDevice.id), `sessionId`, `restaurantId`, `aud: "orderly-guest"`.
- Sent in `Authorization: Bearer` header on guest requests.
- **Not stored in the database.** The GuestDevice record is the server-side reference.
- Revocation is checked by looking up the `GuestDevice` record and verifying `revoked_at IS NULL`.

**Guest token issuance:**
- `POST /auth/guest/join { qr_token [, session_code] }` is the only way to obtain a guest token.
- The backend validates the join credential, creates a GuestDevice record, and returns the signed JWT.
- No registration, no cookie, no password.
- Stored by the client in `localStorage`.

**Guest token expiry and renewal:**
- If the guest JWT expires during a session, the customer re-scans the QR (or the UI detects the 401 and prompts them). `POST /auth/guest/join` with the same table QR creates a new GuestDevice record and issues a new JWT.
- Each new join creates a fresh GuestDevice record. The customer's previous orders (placed by the previous GuestDevice) are still associated with the session and visible on the bill.

**Why not cookies for guest tokens?**
- Guest tokens are session-scoped and short-lived. `localStorage` is an appropriate store for a token that expires in 12 hours and is tied to a specific dining context.
- `httpOnly` cookies would require managing cookie scoping across restaurant domains, which adds complexity with no meaningful security gain for a token that is only useful during an active session.

### Socket.IO Authentication

- Staff connections: pass the access token in the Socket.IO handshake `auth` payload `{ auth: { token: "..." } }`. Server validates, derives room membership from role, joins sockets to appropriate rooms.
- Guest connections: same mechanism with the guest JWT. Server derives session room from `sessionId` claim.
- The client **never specifies which rooms to join**. Room membership is always server-assigned from validated token claims.

## Consequences

- **Positive:** Staff sessions are immediately revocable. Account deactivation has near-immediate effect.
- **Positive:** Guest ordering requires no account creation — low friction, anonymous.
- **Positive:** JWTs are validated without a database lookup on every request (access token validation is signature + expiry only). Only refresh token use and guest request guest-device revocation checks require DB queries.
- **Negative:** "Not fully stateless" — refresh and revocation checks require DB queries. Accepted. This is correct design.
- **Negative:** Guest tokens in localStorage are accessible to page JavaScript. Acceptable — they are session-scoped, short-lived, and the threat model (TH-009) addresses XSS mitigation via CSP.
