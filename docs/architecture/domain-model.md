# Orderly — Domain Model

---

## Overview

This document describes every entity in the Orderly domain model, including its purpose, key fields, relationships, lifecycle, and constraints.

The guiding principle: **every entity must earn its existence**. Entities that could be derived from another are challenged and either justified or rejected.

---

## Entity Relationship Diagram

```mermaid
erDiagram

    Restaurant {
        uuid id PK
        string name
        string slug
        string logo_url
        string address
        jsonb contact
        decimal tax_rate
        decimal service_charge_rate
        enum qr_mode
        timestamp created_at
    }

    RestaurantTable {
        uuid id PK
        uuid restaurant_id FK
        string label
        int capacity
        string qr_token
        boolean is_active
    }

    TableSession {
        uuid id PK
        uuid table_id FK
        enum state
        string session_join_secret_hash
        timestamp opened_at
        timestamp closed_at
        uuid opened_by FK
        uuid closed_by FK
    }

    GuestDevice {
        uuid id PK
        uuid session_id FK
        string display_name
        timestamp joined_at
        timestamp last_seen_at
        timestamp revoked_at
    }

    StaffUser {
        uuid id PK
        uuid restaurant_id FK
        string name
        string email
        string password_hash
        enum role
        boolean is_active
        boolean must_change_password
        timestamp created_at
    }

    StaffRefreshSession {
        uuid id PK
        uuid staff_user_id FK
        string token_hash
        timestamp expires_at
        timestamp revoked_at
        uuid replaced_by_id FK
        timestamp created_at
    }

    MenuCategory {
        uuid id PK
        uuid restaurant_id FK
        string name
        int sort_order
        boolean is_visible
    }

    MenuItem {
        uuid id PK
        uuid category_id FK
        string name
        string description
        string image_url
        decimal base_price
        boolean is_available
        boolean is_veg
        boolean is_vegan
        boolean is_gluten_free
        int sort_order
    }

    ModifierGroup {
        uuid id PK
        uuid menu_item_id FK
        string name
        boolean is_required
        int min_selections
        int max_selections
    }

    ModifierOption {
        uuid id PK
        uuid group_id FK
        string name
        decimal extra_price
        boolean is_available
    }

    Order {
        uuid id PK
        uuid session_id FK
        uuid guest_device_id FK
        enum state
        string idempotency_key
        string special_note
        decimal subtotal_snapshot
        timestamp placed_at
    }

    OrderItem {
        uuid id PK
        uuid order_id FK
        uuid menu_item_id FK
        string item_name_snapshot
        decimal unit_price_snapshot
        int quantity
        string item_note
    }

    OrderItemModifier {
        uuid id PK
        uuid order_item_id FK
        uuid modifier_option_id FK
        string option_name_snapshot
        decimal extra_price_snapshot
    }

    OrderStatusHistory {
        uuid id PK
        uuid order_id FK
        enum from_state
        enum to_state
        uuid changed_by FK
        uuid guest_device_id FK
        string reason
        timestamp changed_at
    }

    ServiceRequest {
        uuid id PK
        uuid session_id FK
        uuid guest_device_id FK
        enum request_type
        enum state
        uuid acknowledged_by FK
        timestamp created_at
        timestamp acknowledged_at
    }

    Bill {
        uuid id PK
        uuid session_id FK
        decimal subtotal
        decimal tax_amount
        decimal service_charge_amount
        decimal total
        decimal tax_rate_snapshot
        decimal service_charge_rate_snapshot
        enum state
        timestamp generated_at
        timestamp paid_at
        timestamp voided_at
    }

    Payment {
        uuid id PK
        uuid bill_id FK
        enum state
        string provider
        timestamp created_at
        timestamp updated_at
    }

    Restaurant ||--o{ RestaurantTable : "has"
    Restaurant ||--o{ StaffUser : "employs"
    Restaurant ||--o{ MenuCategory : "defines"
    MenuCategory ||--o{ MenuItem : "contains"
    MenuItem ||--o{ ModifierGroup : "has"
    ModifierGroup ||--o{ ModifierOption : "offers"
    RestaurantTable ||--o{ TableSession : "hosts"
    TableSession ||--o{ GuestDevice : "joined by"
    TableSession ||--o{ Order : "contains"
    TableSession ||--o{ Bill : "has bills"
    TableSession ||--o{ ServiceRequest : "has"
    GuestDevice ||--o{ Order : "placed by"
    GuestDevice ||--o{ ServiceRequest : "raised by"
    Order ||--o{ OrderItem : "contains"
    Order ||--o{ OrderStatusHistory : "tracks"
    OrderItem ||--o{ OrderItemModifier : "has"
    Bill ||--o| Payment : "paid via"
    StaffUser ||--o{ StaffRefreshSession : "has refresh sessions"
```

---

## Entity Definitions

### Restaurant

**Why it exists:** The top-level tenant entity. All other entities are scoped under a restaurant in the MVP.

**Key fields:**
- `slug` — URL-safe unique identifier used in customer-facing URLs (e.g. `/r/the-plaza/t/{qr_token}`)
- `tax_rate` — Snapshotted at bill generation; changes do not affect existing bills
- `service_charge_rate` — Same snapshot semantics as tax_rate
- `qr_mode` — Enum: `QR_ONLY` | `QR_PLUS_SESSION_CODE`. Controls the join credential required at this restaurant. Configurable by MANAGER via `PUT /admin/restaurant`. Default: `QR_ONLY`.

**Constraints:**
- Slug must be globally unique
- Only one restaurant in MVP (multi-tenancy is a Phase 3 concern)

**Lifecycle:** Created by a platform operator during onboarding. Not deleted in MVP.

---

### RestaurantTable

**Why it exists:** Models a physical table. Each table has a stable `qr_token` embedded in its QR code URL.

**Key fields:**
- `label` — Human-readable label (e.g. "Table 7", "Rooftop 3")
- `qr_token` — Cryptographically random 32-byte value (base64url-encoded). NOT the table UUID. Used as a locator, not as authorization. See ADR-006.
- `is_active` — Whether the table is currently in service

**Constraints:**
- `qr_token` is unique globally, generated at table creation, never changes unless explicitly rotated by MANAGER
- The QR code encodes the `qr_token`, not the table UUID
- Scanning the QR is necessary but not sufficient to join a session — a JOINABLE session must exist and the join credential must be verified

**Lifecycle:** Created by MANAGER. Deactivated (soft-delete) when retired. Never hard-deleted.

---

### TableSession

**Why it exists:** Models one occupancy period at a table. Every order, service request, and bill in a visit is scoped to a TableSession.

**Key fields:**
- `state` — OPEN | ACTIVE | BILL_REQUESTED | CLOSED | CANCELLED
- `session_join_secret_hash` — bcrypt hash of the short join credential. In QR_ONLY mode this is null. In QR_PLUS_SESSION_CODE mode this is set when the session is opened. See ADR-006.
- `opened_by` — StaffUser who opened the session
- `closed_by` — StaffUser who closed the session
- `opened_at / closed_at` — Timestamps for duration tracking

**Constraints:**
- At most one session per table in {OPEN, ACTIVE, BILL_REQUESTED} at any time. Enforced by partial unique index: `UNIQUE (table_id) WHERE state IN ('OPEN','ACTIVE','BILL_REQUESTED')`
- The OPEN → ACTIVE transition is performed atomically inside the GuestDevice join transaction. The implementation **must** acquire a `SELECT ... FOR UPDATE` lock on the `TableSession` row before reading its state, to serialize concurrent first-join requests from multiple devices scanning simultaneously.
- A session in OPEN state allows the first GuestDevice join
- A session in ACTIVE state allows additional GuestDevice joins
- BILL_REQUESTED, CLOSED, CANCELLED block new joins and new orders

**Lifecycle:** Created by WAITER/MANAGER. Transitions through states. Terminal: CLOSED, CANCELLED.

---

### GuestDevice

**Why it exists:** Tracks individual customer devices participating in a session. Enables multi-device ordering without account creation.

**Key fields:**
- `display_name` — Optional name provided by the customer (e.g. "Priya")
- `joined_at` — When this device joined the session
- `last_seen_at` — Optionally updated on each authenticated request (for stale session detection)
- `revoked_at` — Nullable. Set when a WAITER or MANAGER revokes this device. Revoked devices are immediately blocked from all protected operations.

**What is NOT stored here:**
- The raw guest JWT is **not** stored in GuestDevice. The JWT is stateless and contains `GuestDevice.id` in its `sub` claim. The database record is the revocation check.

**Guest JWT claims:**
```json
{
  "sub": "<GuestDevice.id>",
  "sessionId": "<TableSession.id>",
  "restaurantId": "<Restaurant.id>",
  "aud": "orderly-guest",
  "iat": 1720000000,
  "exp": 1720043200
}
```

**Server-side validation chain for every guest-protected request:**
1. Verify JWT signature and expiry
2. Check GuestDevice record exists (from `sub`)
3. Check `GuestDevice.revoked_at` is null
4. Check `GuestDevice.session_id` matches JWT `sessionId`
5. For order placement: check `TableSession.state = 'ACTIVE'`
6. For bill/order viewing: check session state allows read access

**Guest JWT expiry:** Fixed duration (e.g. 12 hours). Session closure does not cryptographically invalidate an already-issued JWT — revocation is enforced by checking `revoked_at` in the database.

**Constraints:**
- A GuestDevice token cannot be reused for a different session
- If a customer clears localStorage and rejoins, a new GuestDevice record is created

**Lifecycle:** Created when a device joins. Logically expires when `revoked_at` is set or the session closes (further join attempts to CLOSED sessions are blocked at the session state check).

---

### StaffUser

**Why it exists:** All restaurant staff who interact with Orderly beyond the customer interface.

**Key fields:**
- `role` — WAITER | KITCHEN | MANAGER (three roles in MVP; ADMIN is a platform-level role out of scope)
- `must_change_password` — Enforces password change on first login
- `restaurant_id` — Ties this user to one restaurant

**Constraints:**
- Passwords hashed with bcrypt, minimum cost factor 12
- Email unique per restaurant
- Role determines authorized API operations (see permission matrix in business-rules.md)
- A deactivated staff user cannot log in but their records are retained for audit

**Lifecycle:** Created by MANAGER. Deactivated (not hard-deleted) when staff leaves.

---

### StaffRefreshSession

**Why it exists:** Provides database-backed refresh token storage to support secure token rotation, revocation on logout, and account deactivation. The system is not purely stateless — refresh token validity requires a database lookup.

**Key fields:**
- `token_hash` — bcrypt or SHA-256 hash of the raw refresh token. The raw token is never stored.
- `expires_at` — Absolute expiry (e.g. 7 days from creation)
- `revoked_at` — Set on logout or account deactivation. Prevents reuse.
- `replaced_by_id` — On refresh rotation: the new StaffRefreshSession's id. Allows detection of token reuse (if an already-replaced token is presented, the entire lineage can be revoked).
- `created_at`

**Refresh token lifecycle:**
1. Login: new StaffRefreshSession created; raw token returned once to client (stored in httpOnly cookie).
2. Refresh request: raw token hashed and compared against active (non-revoked, non-expired) records. If valid: old record marked `revoked_at`, new record created (`replaced_by_id` set), new access token and refresh token returned.
3. Token reuse detection: if a revoked token is presented, all sessions in the same lineage should be revoked (compromise assumed).
4. Logout: current StaffRefreshSession marked `revoked_at`. Access token is short-lived (15 min) and will expire on its own.
5. Account deactivation: all active StaffRefreshSessions for this user are marked `revoked_at`.

**Why not use Redis?** Redis is not in the MVP. Database-backed refresh sessions with periodic cleanup of expired records are sufficient for MVP scale.

---

### MenuCategory

**Why it exists:** Organises menu items into logical groups (Starters, Mains, Drinks, Desserts).

**Key fields:**
- `sort_order` — Controls display order on the customer menu
- `is_visible` — Allows temporarily hiding a category without deleting it

**Constraints:** Cannot be deleted while it contains items.

---

### MenuItem

**Why it exists:** The core item customers browse, add to their local cart, and order.

**Key fields:**
- `base_price` — Current price displayed during browsing. This is **not** what the bill uses — see OrderItem snapshot.
- `is_available` — Toggleable by KITCHEN or MANAGER. Unavailable items are visible but cannot be carted.
- `is_veg / is_vegan / is_gluten_free` — Dietary filter tags
- `sort_order` — Position within category

**Constraints:**
- `base_price` changes are not retroactive to existing orders
- Items cannot be hard-deleted if they appear in any historical OrderItem

---

### ModifierGroup

**Why it exists:** Models a customisation group for a menu item (e.g. "Spice Level").

**Key fields:**
- `is_required` — If true, customer must select at least `min_selections` options
- `min_selections / max_selections` — Selection bounds

**Constraints:** Validated both client-side (UX feedback) and server-side (authoritative).

---

### ModifierOption

**Why it exists:** Individual selectable option within a modifier group.

**Key fields:**
- `extra_price` — Added to base_price when selected. May be 0.
- `is_available` — Can be toggled independently of siblings

**Deletion constraint:** A `ModifierOption` that is referenced by any `OrderItemModifier` record **cannot be hard-deleted**. Attempting deletion returns 409. Use `is_available = false` to hide it from customers. The same rule applies to `ModifierGroup`: a group with any referenced `ModifierOption` cannot be hard-deleted.

---

### Order

**Why it exists:** A discrete submission of one or more items from one GuestDevice. A session may have multiple orders (multiple rounds).

**Key fields:**
- `state` — PLACED | ACCEPTED | PREPARING | READY | SERVED | CANCELLED | REJECTED
- `idempotency_key` — Client-generated UUID, stored on the order. Unique constraint on `(session_id, idempotency_key)`.
- `guest_device_id` — Which device submitted this order
- `subtotal_snapshot` — Sum of (unit_price_snapshot + modifier extra_price_snapshots) × quantity at placement time
- `placed_at`

**Constraints:**
- Must have at least one OrderItem
- State transitions validated server-side against the defined state machine
- `idempotency_key` uniqueness constraint prevents duplicate submissions

---

### OrderItem

**Why it exists:** One line in an order, representing one menu item at a given quantity.

**Key fields:**
- `item_name_snapshot` — Item name at order time
- `unit_price_snapshot` — Item base price at order time
- `quantity`
- `item_note` — Free-text per-item instruction (e.g. "no onions")

**Why snapshots?** Prices and names can change. Historical accuracy of what was ordered and charged requires snapshots at the moment of placement. This is standard in any commercial order system.

**No OrderItem state in MVP.** Item-level cancellation (cancelling one line while keeping others) is not supported. The entire Order is cancelled or rejected. This is a Phase 3 feature.

---

### OrderItemModifier

**Why it exists:** Records which modifier options were selected for an order item at the time of submission.

**Key fields:**
- `option_name_snapshot` — Option name at order time
- `extra_price_snapshot` — Extra cost at order time

---

### OrderStatusHistory

**Why it exists:** Immutable audit trail of every order state change.

**Key fields:**
- `from_state / to_state` — The transition
- `changed_by` — **Nullable** FK to `StaffUser`. Set for staff-triggered transitions. Null for customer-triggered transitions (e.g. `[*] → PLACED`).
- `guest_device_id` — **Nullable** FK to `GuestDevice`. Set for customer-triggered transitions (e.g. order placement). Null for staff-triggered transitions. Exactly one of `changed_by` or `guest_device_id` is non-null for any given record.
- `reason` — Optional text (e.g. "Item out of stock")
- `changed_at`

**Constraints:** Never updated. Never deleted. Records are appended only.

---

### ServiceRequest

**Why it exists:** Customer-initiated request for assistance or bill, tracked as a discrete event.

**Key fields:**
- `request_type` — ASSISTANCE | BILL
- `state` — PENDING | ACKNOWLEDGED | RESOLVED
- `acknowledged_by` — StaffUser who acknowledged it

---

### Bill

**Why it exists:** The financial statement for a table session visit.

**Key fields:**
- `subtotal` — Sum of `subtotal_snapshot` across all non-CANCELLED, non-REJECTED orders in the session
- `tax_amount` — subtotal × tax_rate_snapshot
- `service_charge_amount` — subtotal × service_charge_rate_snapshot
- `total` — subtotal + tax_amount + service_charge_amount
- `tax_rate_snapshot / service_charge_rate_snapshot` — Rates at bill generation time
- `state` — GENERATED | PAID | VOIDED
- `paid_at / voided_at` — Lifecycle timestamps

**Constraints:**
- A session may have multiple Bill records (one per billing cycle, from reopen history)
- At most one non-VOIDED Bill per session at any time: `UNIQUE (session_id) WHERE state != 'VOIDED'`
- Bill amounts are immutable once GENERATED. The only way to change a bill is to VOID it and generate a new one.
- A PAID Bill is terminal. Corrections require MANAGER intervention outside the system in MVP.

**Why one-to-many?** The session reopen feature (BILL_REQUESTED → ACTIVE) voids the current bill and allows a new bill to be generated when the bill is next requested. This lifecycle requires multiple Bill records per session.

---

### Payment

**Why it exists:** Records the payment transaction against a Bill.

**MVP scope only:** The Payment entity is simplified for MVP. Only the MANUAL provider is implemented. Full online payment (webhooks, retries, authorization/capture separation) is Phase 2.

**Key fields (MVP):**
- `provider` — Always "MANUAL" in MVP
- `state` — CREATED | CAPTURED | VOIDED (MVP states only)
- `created_at / updated_at`

**Phase 2 additions (documented for schema planning, NOT implemented in MVP):**
- `provider_payment_id` — External payment reference
- States: PENDING, AUTHORIZED, FAILED, REFUNDED
- A `PaymentAttempt` child entity for per-attempt audit logs (retry history)

**Constraints (MVP):**
- One Payment per Bill
- **A Payment record is created atomically with its Bill** — bill generation and Payment creation occur in the same database transaction. A Bill with no associated Payment record is an invalid state and must not be possible.
- CAPTURED transitions are always atomic with Bill→PAID and Session→CLOSED
- Raw card details are never stored (not relevant in MVP; enforced in Phase 2)

---

## Entities Challenged and Rejected for MVP

| Entity | Decision |
|---|---|
| `Branch` | Deferred to Phase 3. MVP is single-restaurant. |
| `Cart` (server-side) | Cart is client-side only (localStorage). No server entity. Complexity of expiry, sync, and conflicts is avoided. Cart contents become an Order only on submission. |
| `AnalyticsEvent` | Rejected for MVP. Analytics derived from transactional data via queries. |
| `PaymentAttempt` | Deferred to Phase 2. MVP uses MANUAL payment with a single CAPTURED event. Provider retry audit logs are only needed when webhooks are implemented. |
| `Reservation` | Post-MVP. |
| `Inventory` | Post-MVP. |
| `ADMIN role` | Platform-level super-admin is out of MVP scope. MANAGER is the highest restaurant-level role. |
