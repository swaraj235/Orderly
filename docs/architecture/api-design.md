# Orderly — API Design

---

## Design Principles

1. APIs represent **business operations**, not database rows.
2. Business state transitions use explicit action endpoints (e.g. `POST /orders/{id}/accept`), not generic PATCH operations. This makes authorization boundaries explicit and business intent unambiguous.
3. Customers use guest JWTs in the `Authorization: Bearer` header.
4. Staff use JWT access tokens in the `Authorization: Bearer` header.
5. All responses use a consistent envelope format.
6. Errors follow RFC 7807 (Problem Details for HTTP APIs).
7. MVP roles: WAITER | KITCHEN | MANAGER. No ADMIN role in MVP.

---

## Standard Response Envelope

```json
// Success
{
  "data": { ... },
  "meta": { "requestId": "uuid" }
}

// Paginated
{
  "data": [ ... ],
  "pagination": { "page": 1, "pageSize": 20, "total": 84 },
  "meta": { "requestId": "uuid" }
}

// Error (RFC 7807)
{
  "type": "https://orderly.dev/errors/validation-error",
  "title": "Validation Error",
  "status": 422,
  "detail": "Item 'Butter Chicken' is currently unavailable.",
  "instance": "/orders",
  "meta": { "requestId": "uuid" }
}
```

---

## Authentication Domain — `/auth`

| Method | Endpoint | Description | Auth Required |
|---|---|---|---|
| POST | `/auth/staff/login` | Staff login — returns access token + refresh token | None |
| POST | `/auth/staff/refresh` | Rotate refresh token — returns new access token + refresh token | Refresh token (httpOnly cookie) |
| POST | `/auth/staff/logout` | Revoke current refresh session | Access token |
| POST | `/auth/staff/change-password` | Change own password | Access token |
| POST | `/auth/guest/join` | Customer joins a table session | None |

**POST /auth/guest/join**
```json
// Request (QR_ONLY mode — MVP default)
{
  "qr_token": "abc123xyz",
  "display_name": "Priya"        // optional
}

// Request (QR_PLUS_SESSION_CODE mode)
{
  "qr_token": "abc123xyz",
  "session_code": "4827",        // short code from table/waiter
  "display_name": "Priya"
}

// Response 200 — session was OPEN → now ACTIVE, or was already ACTIVE
{
  "data": {
    "guest_token": "eyJ...",     // guest JWT, store in localStorage
    "guest_device_id": "uuid",
    "session_id": "uuid",
    "session_state": "ACTIVE",
    "table_label": "Table 7",
    "restaurant": { "name": "The Plaza", "logo_url": "..." }
  }
}

// Response 404 — no JOINABLE session exists at this table
// Response 403 — session exists but join credential is invalid (QR_PLUS_SESSION_CODE mode)
// Response 409 — session exists but is not in a JOINABLE state (BILL_REQUESTED, CLOSED, CANCELLED)
// Response 429 — join attempt rate limit exceeded
```

**Note on atomicity:** When the joining device is the first to join an OPEN session, the server atomically creates the GuestDevice record and transitions the session to ACTIVE within one database transaction.

---

## Menu Domain — `/menu`

Customer-facing. No authentication required. Menu data is public within a restaurant context.

| Method | Endpoint | Description | Auth Required |
|---|---|---|---|
| GET | `/menu/{restaurant_slug}` | Full menu (categories + items + modifiers) | None |
| GET | `/menu/{restaurant_slug}/categories` | List categories | None |
| GET | `/menu/{restaurant_slug}/items` | List items (filterable) | None |
| GET | `/menu/{restaurant_slug}/items/{item_id}` | Item detail + modifier groups | None |

**GET /menu/{slug}/items?category_id=&available=true&veg=true&search=butter**

---

## Orders Domain — `/orders`

| Method | Endpoint | Description | Auth Required |
|---|---|---|---|
| POST | `/orders` | Place an order | Guest token |
| GET | `/orders/{id}` | Get order detail | Guest token (own session only — server validates `session_id` matches JWT `sessionId` claim) or Staff |
| GET | `/orders?session_id=` | List orders for a session | Staff |
| POST | `/orders/{id}/accept` | Kitchen accepts order | KITCHEN, MANAGER |
| POST | `/orders/{id}/reject` | Kitchen rejects order (cannot fulfill) | KITCHEN, MANAGER |
| POST | `/orders/{id}/start-preparing` | Kitchen begins preparation | KITCHEN, MANAGER |
| POST | `/orders/{id}/mark-ready` | Kitchen marks order ready | KITCHEN, MANAGER |
| POST | `/orders/{id}/mark-served` | Waiter marks order served | WAITER, MANAGER |
| POST | `/orders/{id}/cancel` | Cancel order (see request body below) | WAITER, MANAGER |

**Cancellation state rules enforced server-side:**
- WAITER: may cancel from PLACED or ACCEPTED only
- MANAGER: may cancel from PLACED, ACCEPTED, or PREPARING
- KITCHEN: may only REJECT (not CANCEL)

**POST /orders/{id}/cancel — Request body:**
```json
{
  "reason": "string"   // Required when order state is PREPARING (MANAGER only). Optional for PLACED/ACCEPTED.
}
```

**POST /orders**
```json
// Request
{
  "idempotency_key": "550e8400-e29b-41d4-a716-446655440000",  // UUID v4, client-generated once per submission
  "session_id": "uuid",
  "special_note": "Please avoid peanuts for the whole order",  // optional
  "items": [
    {
      "menu_item_id": "uuid",
      "quantity": 2,
      "item_note": "extra spicy",                              // optional
      "selected_modifiers": [
        { "modifier_option_id": "uuid" }
      ]
    }
  ]
}

// Response 201 — order created
{
  "data": {
    "order_id": "uuid",
    "state": "PLACED",
    "placed_at": "2026-07-08T07:45:00Z",
    "subtotal_snapshot": 500.00,
    "items": [ ... ]
  }
}

// Response 200 — duplicate idempotency key; returns existing order unchanged
// Response 403 — guest token not associated with this session, or GuestDevice revoked
// Response 409 — session is not ACTIVE (BILL_REQUESTED, CLOSED, etc.)
// Response 422 — item unavailable, required modifier not selected, empty order
```

---

## Table Sessions Domain — `/table-sessions`

| Method | Endpoint | Description | Auth Required |
|---|---|---|---|
| POST | `/table-sessions` | Open a new session for a table | WAITER, MANAGER |
| GET | `/table-sessions/{id}` | Get session detail (includes active GuestDevice count) | Staff |
| GET | `/table-sessions?table_id=&state=` | List sessions | Staff |
| POST | `/table-sessions/{id}/reopen` | BILL_REQUESTED → ACTIVE (voids current Bill and Payment) | WAITER, MANAGER |
| POST | `/table-sessions/{id}/cancel` | Cancel OPEN session before anyone joins (OPEN → CANCELLED) | WAITER, MANAGER |
| POST | `/table-sessions/{id}/force-close` | Force-close ACTIVE session; auto-cancels open orders | MANAGER only |
| GET | `/table-sessions/{id}/devices` | List active GuestDevices in session | WAITER, MANAGER |
| POST | `/table-sessions/{id}/devices/{device_id}/revoke` | Revoke a GuestDevice | WAITER, MANAGER |

**Session closure paths — there is no generic `/close` endpoint:**
- `OPEN → CANCELLED`: `POST /table-sessions/{id}/cancel`
- `ACTIVE → CLOSED`: `POST /table-sessions/{id}/force-close` (MANAGER only; auto-cancels open orders; requires mandatory reason)
- `BILL_REQUESTED → CLOSED`: `POST /bills/{id}/mark-paid` (the payment confirmation endpoint)

**POST /table-sessions (open session)**
```json
// Request
{
  "table_id": "uuid",
  "mode": "QR_ONLY"              // or "QR_PLUS_SESSION_CODE" — defaults to restaurant setting
}

// Response 201
{
  "data": {
    "session_id": "uuid",
    "state": "OPEN",
    "session_code": "4827",      // only present if mode = QR_PLUS_SESSION_CODE
    "opened_at": "ISO8601"
  }
}

// Response 409 — table already has a non-terminal session
```


---

## Tables Domain — `/tables`

| Method | Endpoint | Description | Auth Required |
|---|---|---|---|
| GET | `/tables` | List all tables with current session state | Staff |
| POST | `/tables` | Create a table | MANAGER |
| GET | `/tables/{id}` | Table detail + current session | Staff |
| PUT | `/tables/{id}` | Update table label/capacity | MANAGER |
| POST | `/tables/{id}/rotate-qr` | Generate new qr_token (invalidates old QR) | MANAGER |
| GET | `/tables/{id}/qr` | Get QR code image (PNG) | MANAGER |

---

## Service Requests Domain — `/service-requests`

| Method | Endpoint | Description | Auth Required |
|---|---|---|---|
| POST | `/service-requests` | Customer raises ASSISTANCE or BILL request | Guest token |
| GET | `/service-requests?state=&session_id=` | List requests | Staff |
| POST | `/service-requests/{id}/acknowledge` | Waiter acknowledges | WAITER, MANAGER |
| POST | `/service-requests/{id}/resolve` | Waiter resolves | WAITER, MANAGER |

**POST /service-requests { type: "BILL" }** triggers:
1. Bill generation (from all non-cancelled orders in session) and Payment record creation (CREATED state) — single transaction
2. Session state transition: ACTIVE → BILL_REQUESTED
3. Real-time notification to waiter room

**Note on BILL-type ServiceRequest lifecycle:** A BILL-type ServiceRequest does not follow the PENDING → ACKNOWLEDGED → RESOLVED lifecycle in the same way as ASSISTANCE requests. It is automatically RESOLVED as part of the `POST /bills/{id}/mark-paid` atomic transaction. Staff should not need to manually resolve BILL-type requests.

Service requests are only allowed while the session is ACTIVE.

---

## Bills Domain — `/bills`

| Method | Endpoint | Description | Auth Required |
|---|---|---|---|
| GET | `/bills/{id}` | Get bill detail | Guest token (own session) or Staff |
| GET | `/bills?session_id=` | Get current non-VOIDED bill for a session | Staff or Guest token |
| POST | `/bills/{id}/mark-paid` | Confirm manual payment (atomic closure) | WAITER, MANAGER |
| POST | `/bills/{id}/void` | Void a bill (used by reopen; rarely direct) | MANAGER |

**POST /bills/{id}/mark-paid**

This is the critical atomic operation for MVP payment:

```
Single database transaction:
  1. Payment.state: CREATED → CAPTURED
  2. Bill.state: GENERATED → PAID; Bill.paid_at = NOW()
  3. TableSession.state: BILL_REQUESTED → CLOSED; Session.closed_at = NOW(), Session.closed_by = staff_user_id
  4. All PENDING or ACKNOWLEDGED BILL-type ServiceRequests for this session → RESOLVED
If any step fails: full rollback. No inconsistent intermediate states.
```

Response 200 on success.
Response 409 if Bill is already PAID or VOIDED.
Response 409 if Session is not in BILL_REQUESTED state.

**Bill creation** is a side effect of `POST /service-requests { type: "BILL" }`. There is no standalone `POST /bills` endpoint — bills are never created directly by clients.

---

## Kitchen Domain — `/kitchen`

| Method | Endpoint | Description | Auth Required |
|---|---|---|---|
| GET | `/kitchen/orders` | Active order queue for KDS | KITCHEN, MANAGER |
| GET | `/kitchen/orders?state=PLACED,ACCEPTED,PREPARING` | Filtered order queue | KITCHEN, MANAGER |

The KDS re-fetches this endpoint on Socket.IO reconnect to resynchronize state. Real-time events are supplementary optimizations; REST is always the source of truth.

---

## Admin Domain — `/admin`

### Menu Management

| Method | Endpoint | Description | Auth Required |
|---|---|---|---|
| GET | `/admin/categories` | List categories | MANAGER |
| POST | `/admin/categories` | Create category | MANAGER |
| PUT | `/admin/categories/{id}` | Update category | MANAGER |
| DELETE | `/admin/categories/{id}` | Delete category (must be empty — returns 409 if items exist) | MANAGER |
| GET | `/admin/items` | List menu items | MANAGER |
| POST | `/admin/items` | Create item | MANAGER |
| PUT | `/admin/items/{id}` | Update item | MANAGER |
| POST | `/admin/items/{id}/toggle-availability` | Toggle item available flag | MANAGER, KITCHEN |
| GET | `/admin/modifier-groups?item_id=` | List modifier groups for item | MANAGER |
| POST | `/admin/modifier-groups` | Create modifier group | MANAGER |
| PUT | `/admin/modifier-groups/{id}` | Update modifier group | MANAGER |
| DELETE | `/admin/modifier-groups/{id}` | Delete modifier group (returns 409 if any option has historical OrderItemModifier records) | MANAGER |
| POST | `/admin/modifier-options` | Create modifier option | MANAGER |
| PUT | `/admin/modifier-options/{id}` | Update option | MANAGER |
| DELETE | `/admin/modifier-options/{id}` | Delete option (returns 409 if referenced by any OrderItemModifier record) | MANAGER |

### Staff Management

| Method | Endpoint | Description | Auth Required |
|---|---|---|---|
| GET | `/admin/staff` | List staff accounts | MANAGER |
| POST | `/admin/staff` | Create staff account (WAITER or KITCHEN role) | MANAGER |
| PUT | `/admin/staff/{id}` | Update name, email, role | MANAGER |
| POST | `/admin/staff/{id}/deactivate` | Deactivate staff account and revoke all refresh sessions | MANAGER |
| POST | `/admin/staff/{id}/reset-password` | Issue temporary password, set must_change_password | MANAGER |

### Restaurant Settings

| Method | Endpoint | Description | Auth Required |
|---|---|---|---|
| GET | `/admin/restaurant` | Get restaurant settings | MANAGER |
| PUT | `/admin/restaurant` | Update name, tax_rate, service_charge_rate, qr_mode | MANAGER |

---

## Analytics Domain — `/analytics`

Derived from transactional data. No separate analytics store in MVP.

| Method | Endpoint | Description | Auth Required |
|---|---|---|---|
| GET | `/analytics/summary?from=&to=` | Revenue, order count, average order value | MANAGER |
| GET | `/analytics/top-items?from=&to=` | Top selling items by quantity | MANAGER |

---

## Health Domain

| Method | Endpoint | Description | Auth Required |
|---|---|---|---|
| GET | `/health` | Liveness check | None |
| GET | `/health/ready` | Readiness check (DB connectivity, etc.) | None |

---

## Real-Time Events (Socket.IO)

### Authorization at Handshake

The Socket.IO server authenticates connections at the handshake phase before any room subscription occurs. The client sends its JWT in the handshake auth payload (`{ auth: { token: "..." } }`). The server validates the token and determines authorized rooms from the token's claims.

**The client never specifies which rooms to join.** Room membership is derived server-side from the authenticated identity.

```
Staff JWT:     role + restaurantId → server joins socket to restaurant room(s) based on role
Guest JWT:     sessionId + GuestDevice.id → server joins socket to session room and order tracking room
```

### Authorized Room Assignments

| JWT Type | Server-Assigned Rooms |
|---|---|
| WAITER | `restaurant:{restaurantId}:waiter` |
| KITCHEN | `restaurant:{restaurantId}:kitchen` |
| MANAGER | `restaurant:{restaurantId}:waiter`, `restaurant:{restaurantId}:kitchen` |
| Guest | `session:{sessionId}` |

### Events Emitted by Server

| Event | Room | Payload | Trigger |
|---|---|---|---|
| `order.placed` | kitchen room, waiter room | order summary | POST /orders |
| `order.state_changed` | session room, waiter room | `{ orderId, newState }` | Any order transition |
| `order.ready` | waiter room | `{ orderId, tableLabel }` | PREPARING → READY |
| `service_request.created` | waiter room | `{ type, tableLabel, sessionId }` | POST /service-requests |
| `session.state_changed` | session room, waiter room | `{ sessionId, newState }` | Any session transition |
| `bill.generated` | session room, waiter room | `{ billId, total }` | Bill generation |

### Token Expiry and Reconnection

- If a guest JWT expires, the client cannot authenticate the next Socket.IO handshake. The customer is prompted to rejoin the session via `POST /auth/guest/join` (which issues a new JWT if the session is still ACTIVE).
- On any reconnect, the client re-fetches current state via the relevant REST endpoint. Socket.IO events are delivery optimizations; REST is always the source of truth.
- If a GuestDevice is revoked mid-connection, the server closes the socket with a `4401` error code. The client displays "You have been removed from this session."

### Incorrect SSE Rationale Correction

An earlier version of this document stated that SSE was rejected because browser connection limits are shared across all devices in a restaurant. This was inaccurate. Browser connection limits (typically 6 per origin in HTTP/1.1) are per browser context (per tab/device), not shared across separate physical devices. Each customer device has its own connection pool.

Socket.IO is chosen instead because: (a) it provides a room abstraction that maps cleanly to sessions and restaurant-level broadcast scopes; (b) it handles automatic reconnection with exponential backoff; (c) it falls back to HTTP long-polling when WebSockets are unavailable; (d) the in-process `io.to(room).emit()` pattern is simple and well-understood. These are the real reasons for the choice.
