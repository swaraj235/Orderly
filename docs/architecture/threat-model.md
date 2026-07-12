# Orderly — Threat Model

---

## Scope

This threat model covers the MVP scope: one restaurant, multiple tables, staff authentication, customer ordering, kitchen display, and manual billing.

Payment gateway threats are addressed separately when Phase 2 begins.

---

## Threat Analysis

### TH-001: QR Code Photograph — Remote or Delayed Joining

**Description:** An attacker photographs a table QR code and, months later during an active session at that restaurant, scans it from a remote location to join the session and place orders.

**Risk:** Orders placed by an unauthorized device appear on the KDS and are included in the table's bill.

**Analysis of the permanent `qr_token` design:**
The `qr_token` is a locator for the physical table — it identifies *which table* the customer is scanning, but does not authorize joining the session. Joining requires:
1. A JOINABLE session to exist (staff-opened, not auto-created)
2. In QR_PLUS_SESSION_CODE mode: proof of the current `session_join_secret` (a short code generated when the session is opened)

**Mitigations by operating mode:**

**QR_ONLY mode (MVP default):**
- The permanent QR alone, during an active session, is sufficient to join.
- Residual risk is low in practice: join attempts are rate-limited; orders appear on the KDS with the table label; kitchen/waiter staff would detect and reject unexpected orders; ordering from a remote location is detectable (no physical presence to receive served items).
- Accepted for MVP in controlled environments (e.g. demos, low-risk settings).

**QR_PLUS_SESSION_CODE mode (recommended for production):**
- When staff opens a session, a cryptographically random short code (4–6 digits or alphanumeric) is generated.
- `session_join_secret_hash` stores a bcrypt hash of this code in the TableSession record.
- The code is displayed on the table (a small printed card, shown on a staff device, or communicated verbally).
- The customer submits both the `qr_token` and the `session_code` to `POST /auth/guest/join`.
- The backend verifies the submitted code against `session_join_secret_hash`.
- Failed attempts are rate-limited (max 5 per IP per 15 minutes).
- When the session closes, the secret is invalidated (the session is no longer JOINABLE).
- This prevents a photographed QR from being sufficient to join a future session, because each session has a unique, ephemeral code unknown to the attacker.

**MVP default and upgrade path:**
- Default: QR_ONLY (simpler, lower friction, appropriate for demo environments)
- Recommended upgrade: QR_PLUS_SESSION_CODE before production deployment in a real restaurant
- Both modes are supported by the same API endpoint; the mode is a per-restaurant configuration

**Residual risk (QR_ONLY mode):** Low. Accepted. Documented as a known trade-off.  
**Residual risk (QR_PLUS_SESSION_CODE mode):** Negligible. The session code changes with each session.

---

### TH-002: Guessing Another Table's QR Token

**Description:** A customer manually edits the QR URL to change `qr_token` to another table's value, attempting to join or order for that table.

**Risk:** Orders appear at the wrong table. Confusion on the KDS.

**Mitigation:**
1. `qr_token` is a cryptographically random 32-byte value (base64url, ~256-bit entropy). Guessing is computationally infeasible.
2. Even if the token of another table is obtained (e.g. photographed), joining requires either no rate limit remaining or a valid session code (in QR_PLUS_SESSION_CODE mode).
3. A GuestDevice token is session-scoped. Changing the URL after joining does not transfer the device to another session — the JWT contains the `sessionId` claim which is validated server-side.

**Status:** Not a practical risk given opaque tokens and server-side session validation.

---

### TH-003: Replay Attacks / Duplicate Order Submission

**Description:** A customer double-taps "Place Order," or a slow network causes the client to retry a timed-out request that actually succeeded.

**Risk:** Duplicate kitchen tickets; overcharging on the bill.

**Mitigation:**
1. The client generates a UUID v4 idempotency key once per logical order submission. This key is reused on retries.
2. The server stores the idempotency key on the Order record.
3. A database unique constraint on `(session_id, idempotency_key)` is the definitive guard. If the same key is received again, the existing order is returned without creating a duplicate.
4. This constraint does not have a TTL. It persists for the lifetime of the database record. Application-level cleanup of very old session records (archiving) is a separate operational concern.

**Status:** Fully mitigated.

---

### TH-004: Fake Payment Success (Phase 2 Concern)

**Description:** An attacker intercepts or forges a client-side payment callback to mark a bill as PAID without paying.

**Risk:** Unpaid meals.

**Mitigation:**
- In MVP: only `POST /bills/{id}/mark-paid` (a staff-authenticated endpoint) marks a bill as PAID. A customer cannot mark their own bill paid. No client-side assertion is trusted.
- In Phase 2: payment state is driven exclusively by provider webhooks. CAPTURED is the only terminal payment state accepted. Webhooks are verified via HMAC signature before processing. The client callback is informational only.

**Status (MVP):** Not applicable — waiter-only manual payment.

---

### TH-005: Unauthorized Access to Staff Dashboards

**Description:** An attacker attempts to access the waiter, kitchen, or manager dashboard without credentials.

**Risk:** Order manipulation, menu changes, session closure.

**Mitigation:**
1. All staff routes require a valid JWT access token in the `Authorization: Bearer` header.
2. Access tokens expire in 15 minutes. Refresh tokens are database-backed and can be revoked.
3. Role is embedded in the JWT at login time, from the database record — never from client input.
4. Every protected route specifies the minimum required role and validates it server-side.
5. Staff login is rate-limited (5 failed attempts per 15 minutes per IP).

---

### TH-006: Privilege Escalation

**Description:** A WAITER attempts to call MANAGER-only endpoints.

**Risk:** Unauthorized menu changes, staff creation, session force-close.

**Mitigation:**
1. Role is embedded in the JWT at login, derived from `StaffUser.role` in the database — not from any client-supplied value.
2. Every protected route middleware validates the JWT role against the required minimum role for that endpoint.
3. Client-side role checks are purely UI convenience. The server re-validates on every request.

---

### TH-007: Insecure Direct Object References (IDOR)

**Description:** A staff user from one context guesses UUIDs to access resources they shouldn't. Additionally, a guest device may attempt to access orders from a different session.

**Risk:** Cross-table or cross-session data access.

**Mitigation:**
1. Every resource lookup is scoped to the authenticated user's restaurant. Example: `WHERE table.id = $1 AND table.restaurant_id = $2` where `restaurant_id` comes from the JWT, not the request.
2. Guest JWT contains `sessionId` — any guest request accessing a resource from a different session is rejected. For `GET /orders/{id}`, the server validates that `order.session_id` matches the JWT `sessionId` claim, not just that `order.guest_device_id` matches the JWT `sub`.
3. UUIDs (v4) are used for all identifiers — not sequential integers.
4. Authorization tests must include cross-session and cross-restaurant access attempts.

---

### TH-008: SQL Injection

**Description:** An attacker injects SQL through order notes, menu item descriptions, or search queries.

**Risk:** Data exfiltration or corruption.

**Mitigation:**
1. All database queries use Drizzle ORM's parameterized query builder. Raw string concatenation into SQL is never used.
2. All request bodies are validated with Zod schemas before reaching any service or repository layer.
3. Input is treated as data, never as SQL code.

---

### TH-009: XSS via User-Supplied Content

**Description:** A staff member embeds a `<script>` tag in a menu item description or order note, and it executes in another user's browser.

**Risk:** Guest JWT theft, phishing from the ordering UI.

**Mitigation:**
1. React's `{expression}` rendering HTML-encodes all text by default. No `dangerouslySetInnerHTML` is used with user-supplied content.
2. All text fields store plain text. Rich text is not supported in MVP.
3. `Content-Security-Policy` header is configured to restrict script sources to known origins.

---

### TH-010: CSRF

**Description:** A malicious website tricks a logged-in staff member into performing actions via a forged request.

**Risk:** Unintended order cancellation, session changes.

**Mitigation:**
1. Staff APIs use `Authorization: Bearer {token}` headers, not cookies. CSRF attacks cannot forge custom headers cross-origin.
2. Refresh tokens are stored in `httpOnly`, `SameSite=Strict`, `Secure` cookies, which are protected from CSRF by the SameSite attribute and only transmitted over HTTPS.

---

### TH-011: Webhook Forgery (Phase 2)

**Description:** An attacker sends a forged webhook to mark a payment as CAPTURED.

**Risk:** Bill marked PAID without actual payment.

**Mitigation (Phase 2):**
1. Every webhook payload is verified against the provider's HMAC signature before processing.
2. The `provider_payment_id` in the webhook is validated against a known Payment record.
3. Duplicate webhooks return 200 with no repeated side effects (idempotent processing).

---

### TH-012: Brute Force Login

**Description:** Automated attempts to guess a staff member's password, or automated guest join attempts using a known `qr_token`.

**Risk:** Unauthorized access to staff dashboards; remote joining of active sessions in QR_ONLY mode.

**Mitigation:**
1. Staff login rate limiting: 5 failed attempts per 15 minutes per IP. Exceeded attempts return 429.
2. Guest join rate limiting: limited per `(IP address + qr_token)` pair — not per IP alone. Using per-IP limits would block legitimate customers sharing the same restaurant WiFi NAT. Max 10 attempts per `(IP + qr_token)` per 15 minutes.
3. bcrypt with cost factor 12 (~300ms per hash) makes each staff login attempt slow.
4. No username enumeration: "wrong email" and "wrong password" return the same generic 401 response.

---

### TH-013: Leaked Secrets

**Description:** Database credentials, JWT signing secret, or API keys committed to the git repository.

**Risk:** Complete system compromise.

**Mitigation:**
1. All secrets in environment variables. No hardcoded secrets in source code.
2. `.env` files in `.gitignore`.
3. `.env.example` committed with placeholder values only.
4. GitHub Actions uses encrypted secrets.
5. Secret scanning enabled on the repository (GitHub's built-in secret scanning).

---

### TH-014: GuestDevice Abuse / Malicious Session Participant

**Description:** A legitimate customer at the table abuses their guest JWT to spam orders or disrupt service.

**Risk:** Billing confusion; kitchen overloaded.

**Mitigation:**
1. Order placement is rate-limited per GuestDevice token (e.g. max 5 orders per minute per device).
2. Order placement is rate-limited per session (e.g. max 20 orders per minute per session).
3. WAITER or MANAGER can revoke a specific GuestDevice via `POST /table-sessions/{id}/devices/{device_id}/revoke`. The revocation is checked on every subsequent request by that device.
4. Revoking a GuestDevice closes its Socket.IO connection with a specific error code.

---

### TH-015: Staff Refresh Token Theft

**Description:** An attacker obtains a raw refresh token from a staff member's browser.

**Risk:** Long-lived unauthorized access.

**Mitigation:**
1. Refresh tokens are stored in `httpOnly`, `SameSite=Strict`, `Secure` cookies — inaccessible to JavaScript and only transmitted over HTTPS.
2. Refresh tokens are short-lifetime database-backed records (`StaffRefreshSession.token_hash`). Raw tokens are hashed before storage.
3. Token rotation: each refresh generates a new token and revokes the old one. Reuse of a rotated token indicates compromise; the entire lineage is revoked.
4. Account deactivation immediately revokes all active refresh sessions.

---

## Security Controls Summary

| Control | Mechanism |
|---|---|
| Staff authentication | JWT (15-min access) + database-backed refresh sessions (7-day) + bcrypt |
| Guest authentication | Session-scoped JWT + GuestDevice revocation check |
| Staff authorization | Server-side RBAC on every route; role from JWT not client |
| Session isolation | Guest JWT contains sessionId; guest order access validated against session_id claim, not just guest_device_id |
| QR security | Permanent `qr_token` as locator; optional `session_join_secret` for authorization |
| Remote join prevention | QR_PLUS_SESSION_CODE mode; join attempt rate limiting |
| Idempotency | Client-generated key; DB unique constraint; no TTL on constraint |
| Input validation | Zod schemas on all request bodies |
| SQL injection | Drizzle parameterized queries only |
| XSS | React encoding + CSP headers |
| CSRF | Bearer token auth; httpOnly SameSite=Strict Secure cookie for refresh token |
| Rate limiting | Login (5/15min/IP), guest join (10/15min per IP+qr_token), order placement (per device + per session) |
| GuestDevice revocation | Server-side check on every guest request; socket disconnection on revoke |
| Secrets | Environment variables; gitignore; secret scanning in CI |
| Payment (MVP) | Waiter-only manual confirmation; no client assertion trusted |
| Audit trail | OrderStatusHistory immutable; all state changes logged with actor and reason |
| Privilege escalation | Role derived from DB at login; validated on every request |
| IDOR | All queries scoped by restaurantId from JWT; guest requests additionally scoped by sessionId |
