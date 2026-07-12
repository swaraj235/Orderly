# ADR-006: QR Code Security Strategy — Stable Token + Session Credential

**Status:** Accepted  
**Date:** 2026-07-08  
**Deciders:** Swaraj (lead engineer)

---

## Context

Orderly uses permanent QR codes printed on table cards. Each QR code encodes a URL containing the table's `qr_token`. Scanning the QR is the customer's entry point into the ordering experience.

The security challenge: **the QR code URL is permanently visible** — it can be photographed, shared, and accessed from anywhere. Yet ordering must be restricted to customers physically present at the table during an active session.

This ADR documents the two supported operating modes and the rationale for choosing QR_ONLY as the MVP default.

---

## Background: Why a Permanent QR Token?

An alternative approach is a session-specific QR code (a new QR code generated for each session). This would make the QR URL itself a session credential.

**Problems with session-specific QR codes:**
- Requires a physical mechanism to display a new QR code at each table at the start of every session (digital table display, printed by staff, etc.)
- Adds operational complexity: QR codes must be printed or displayed by staff for each seating. If the display fails or the printer is offline, customers cannot order.
- The QR token in the URL is visible in the browser address bar and can be copied — a session-specific code that leaks this way offers limited additional security.
- The permanent QR code is simpler and more reliable for a restaurant setting.

**Conclusion:** The `qr_token` is permanent and is a **locator** — it identifies which physical table the customer is at. It is not an authorization credential by itself.

---

## Mode 1: QR_ONLY (MVP Default)

### How it works
1. Customer scans the QR code.
2. Client sends `POST /auth/guest/join { qr_token }`.
3. Server looks up the table by `qr_token`.
4. Server checks for a JOINABLE session (OPEN or ACTIVE).
5. If found: creates GuestDevice, issues guest JWT, returns it.
6. No other credential required.

### Security model
- A staff-opened session is the authorization gate. Scanning the QR when no active session exists returns 404.
- Prevents the most common abuse scenario: photographed QR codes from a closed restaurant are useless outside service hours.
- Does not prevent a remote attacker from joining a session during an active service using a photographed QR. This is the residual risk.

### Residual risk: acceptable for MVP
- Join attempts are rate-limited.
- Orders placed by a remote device appear on the KDS with the physical table label; kitchen and waiter staff detect unexpected orders.
- A remote attacker receives no physical food: items are prepared and delivered to the physical table.
- Accepted for demo environments, pilot deployments, and educational purposes.

---

## Mode 2: QR_PLUS_SESSION_CODE (Recommended for Production)

### How it works
1. WAITER or MANAGER opens a session via `POST /table-sessions`. The server generates a `session_code` — a cryptographically random 4–6 character alphanumeric string.
2. The raw `session_code` is returned to the staff member (shown on their dashboard). The server stores `session_join_secret_hash = bcrypt_hash(session_code)` on the `TableSession` record.
3. The staff member communicates the code to the customer (written on a small table card, shown on a table display, or provided verbally).
4. Customer scans the QR and enters the code in the UI: `POST /auth/guest/join { qr_token, session_code }`.
5. Server verifies: `bcrypt_verify(session_code, session.session_join_secret_hash)`.
6. On success: GuestDevice created, guest JWT issued.
7. On failure: 403 returned. Failed attempts are rate-limited (5 per IP per 15 minutes).
8. When the session closes, the `session_join_secret_hash` is no longer checked (the session is terminal and no joins are accepted).

### Why per-session codes are effective
- Each session generates a unique code. Even if a previous session's code was observed, it is useless for a new session.
- The permanent QR code alone is insufficient — an attacker would also need the current session's ephemeral code.
- The session code is short-lived (only valid while the session is JOINABLE).

### Operational consideration
- Adds one small step to the session-open workflow for staff (displaying or communicating the code).
- Suitable for restaurants with physical table displays or a small, controlled seating area where staff can manage code distribution.

---

## Schema Implication

`TableSession.session_join_secret_hash` — nullable. Null in QR_ONLY mode. Set at session creation in QR_PLUS_SESSION_CODE mode.

The mode is a restaurant-level setting, configurable by MANAGER.

---

## Summary

| Property | QR_ONLY | QR_PLUS_SESSION_CODE |
|---|---|---|
| Join credential | `qr_token` only | `qr_token` + `session_code` |
| `session_join_secret_hash` | null | bcrypt hash of session code |
| Remote join prevention | Weak (staff-opened session is the only gate) | Strong (ephemeral per-session secret) |
| Operational complexity | Low | Low-medium (staff communicates code) |
| MVP default | ✓ | — |
| Production recommendation | — | ✓ |

## Consequences

- **Positive:** Both modes use the same API endpoint and data model. Upgrading from QR_ONLY to QR_PLUS_SESSION_CODE requires only a restaurant setting change and staff training — no schema migration.
- **Positive:** The permanent QR code retains its operational simplicity (print once, never replace unless compromised).
- **Positive:** QR_PLUS_SESSION_CODE provides strong authorization: the photographed QR is useless without knowing the current session code.
- **Negative:** QR_PLUS_SESSION_CODE adds an operational step. Restaurant staff must distribute the session code. For a solo demo, QR_ONLY is simpler.
