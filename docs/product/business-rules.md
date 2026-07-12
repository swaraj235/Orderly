# Orderly — Business Rules

---

## BR-001: Table Session Rules

**BR-001.1** Every order must belong to a TableSession in ACTIVE state. A session in any other state (OPEN, BILL_REQUESTED, CLOSED, CANCELLED) does not permit new orders.

**BR-001.2** A TableSession is created explicitly by a WAITER or MANAGER. Customers cannot create sessions by scanning a QR code.

**BR-001.3** A table may have at most one session in state OPEN, ACTIVE, or BILL_REQUESTED at any time. This is enforced by a database partial unique index on `(table_id) WHERE state IN ('OPEN','ACTIVE','BILL_REQUESTED')`.

**BR-001.4** A session can only be CLOSED or CANCELLED by a WAITER or MANAGER.

**BR-001.5** Once a session is CLOSED or CANCELLED, no new orders may be placed and no new GuestDevices may join. Any attempt returns a 409 Conflict.

**BR-001.6** The QR code encodes a stable `qr_token` that identifies the physical table. It does not encode session information. The session is looked up at scan time.

**BR-001.6a** In QR_ONLY mode (MVP default): a customer scans the QR and the backend checks for a JOINABLE session (OPEN or ACTIVE). If none exists, the customer sees "Please ask your waiter to open your session."

**BR-001.6b** In QR_PLUS_SESSION_CODE mode (recommended for production): after scanning the QR, the customer must additionally provide a short session code displayed on the table or given by the waiter. This prevents remote ordering via a photographed QR during an active session.

**BR-001.7** Sessions do not auto-expire on a timer in the MVP. Staff closes them explicitly. The manager dashboard flags sessions older than 8 hours as stale.

**BR-001.8** A GuestDevice that joins a session in OPEN state causes the session to transition atomically to ACTIVE. This transition is performed inside a database transaction that also creates the GuestDevice record, ensuring the session is never left in OPEN state after the first join.

**BR-001.9** Additional GuestDevices may join a session that is already ACTIVE.

**BR-001.10** GuestDevices may NOT join a session in BILL_REQUESTED, CLOSED, or CANCELLED state.

**BR-001.11** When a MANAGER force-closes an ACTIVE session (`POST /table-sessions/{id}/force-close`), all orders in PLACED, ACCEPTED, or PREPARING state are automatically CANCELLED within the same database transaction. The cancellation reason is recorded as "Session force-closed by manager" in OrderStatusHistory. Any GENERATED Bill is VOIDED and its associated Payment is VOIDED in the same transaction. This auto-cancellation is not optional and cannot be bypassed.

---

## BR-002: Multi-Customer at One Table

**BR-002.1** In the MVP, all customers at a table share one session and one cumulative bill. There is no per-person cart segregation or bill splitting.

**BR-002.2** Multiple devices may scan the same QR and join a JOINABLE session. Each device receives its own GuestDevice record and a unique guest JWT.

**BR-002.3** Each device has its own independent local cart (client-side only, stored in localStorage). A cart is not synced across devices. When a device submits an order, that order is created independently and associated with the shared session.

**BR-002.4** There is no collaborative cart in the MVP. Device A cannot see Device B's cart before submission.

**BR-002.5** The bill always reflects all non-cancelled orders placed by all devices in the session.

---

## BR-003: Order Placement Rules

**BR-003.1** An order must contain at least one item.

**BR-003.2** The session must be in ACTIVE state at the moment of order submission. OPEN, BILL_REQUESTED, CLOSED, and CANCELLED sessions return 409.

**BR-003.3** If a required modifier group exists on an item, the customer must select at least one option. The backend validates this independently.

**BR-003.4** If any item in the order is marked unavailable at submission time, the backend rejects the entire order with a 422 and returns which items are unavailable. The customer must remove those items and resubmit.

**BR-003.5** OrderItem prices and modifier option prices are snapshotted at the time of order submission. Subsequent menu price changes do not affect existing OrderItems.

**BR-003.6** The customer cannot modify an order after it has been placed. They can place a new order round in the same session.

**BR-003.7** Orders are protected against double-submission by a client-generated idempotency key. The server stores the key with the Order. Resubmission of the same key returns the existing order. The database uniqueness constraint on `(session_id, idempotency_key)` is the authoritative guard.

---

## BR-004: Order Cancellation and Rejection Rules

**BR-004.1** A customer cannot directly cancel or reject an order in the MVP.

**BR-004.2** REJECT means the kitchen cannot fulfill the order (e.g. item out of stock, equipment failure). Only KITCHEN or MANAGER may REJECT an order. REJECT is valid only from PLACED state.

**BR-004.3** CANCEL means the order is being stopped for operational or customer-driven reasons. Only WAITER or MANAGER may CANCEL an order. Valid cancellation windows by state:
- PLACED: WAITER or MANAGER may cancel.
- ACCEPTED: WAITER or MANAGER may cancel.
- PREPARING: MANAGER only (exceptional; e.g. customer left).
- READY or SERVED: cancellation is not permitted. Any adjustment requires a bill correction by the manager.

**BR-004.4** A CANCELLED or REJECTED order is retained in the database. It is never hard-deleted. Its subtotal is excluded from the bill.

**BR-004.5** Item-level cancellation (cancelling one OrderItem while keeping others) is not supported in MVP. The whole Order is cancelled or rejected. The customer may place a corrected new order for the remaining items.

---

## BR-005: Billing Rules

**BR-005.1** A Bill is generated from all non-CANCELLED, non-REJECTED orders in a session at the time of generation.

**BR-005.2** A Bill reflects the snapshotted prices from OrderItems, not current menu prices.

**BR-005.3** Tax and service charge are applied at the rates configured for the restaurant **at the time of bill generation**, not at session opening time.

**BR-005.4** In the MVP, a Bill is a single document covering the whole table. Bill splitting is a Phase 2 feature.

**BR-005.5** A Bill is generated when the customer requests it (via ServiceRequest of type BILL) or when the waiter initiates it. Generation transitions the session to BILL_REQUESTED state.

**BR-005.6** After bill generation, new orders and new GuestDevice joins are blocked. Placing an order while in BILL_REQUESTED state returns 409 with message "Bill has been requested. Please ask your waiter if you need to add items."

**BR-005.7** A session may have multiple Bill records over its lifetime, but at most one Bill in non-VOIDED state at any time. This is enforced by a database partial unique index on `(session_id) WHERE state != 'VOIDED'`.

**BR-005.8** If the waiter reopens a BILL_REQUESTED session (transitions back to ACTIVE), the current Bill is VOIDED. When the bill is requested again, a new Bill is generated and calculated fresh from all applicable orders.

**BR-005.9** Cart values shown to customers before order submission are **estimates**. The final bill total is authoritative.

**BR-005.10** A Bill is marked PAID only by a WAITER or MANAGER confirming manual payment. This is a single atomic operation that: captures the Payment, marks the Bill as PAID, and closes the TableSession. No inconsistent intermediate states are possible.

---

## BR-006: Menu Availability

**BR-006.1** Items marked unavailable are visible to customers (with an "Unavailable" label) but cannot be added to the cart.

**BR-006.2** Item availability may be toggled by KITCHEN role (for real-time stockout) or MANAGER (for scheduled changes).

**BR-006.3** Categories cannot be deleted while they contain items. Items must be removed or reassigned first.

**BR-006.4** A price change on a MenuItem does not affect any existing OrderItems. OrderItems store their own snapshot price.

**BR-006.5** A `ModifierGroup` cannot be hard-deleted if any of its `ModifierOption` records are referenced by existing `OrderItemModifier` records. A `ModifierOption` cannot be hard-deleted if it is referenced by any `OrderItemModifier` record. Both operations return 409. Use `is_available = false` on the option to hide it from customers without breaking historical data integrity.

---

## BR-007: Service Requests

**BR-007.1** A customer may raise a ServiceRequest of type ASSISTANCE or BILL at any time during an ACTIVE session.

**BR-007.2** A ServiceRequest of type BILL triggers bill generation (and atomic Payment record creation) and transitions the session to BILL_REQUESTED state. A BILL-type ServiceRequest is automatically RESOLVED as part of the `POST /bills/{id}/mark-paid` atomic transaction. Staff do not need to manually resolve BILL-type ServiceRequests.

**BR-007.3** A ServiceRequest is acknowledged by a WAITER or MANAGER, which records the acknowledgement but does not delete the request.

**BR-007.4** Multiple simultaneous service requests from the same session are allowed.

---

## BR-008: Staff Authentication

**BR-008.1** All staff accounts (WAITER, KITCHEN, MANAGER) must authenticate via email and password.

**BR-008.2** Default passwords must be changed on first login (enforced by `must_change_password` flag).

**BR-008.3** A staff account is associated with exactly one restaurant in the MVP.

**BR-008.4** Role permissions are enforced server-side on every request. Client-side role checks are UI convenience only and have no security value.

**BR-008.5** Staff sessions are managed via JWT access tokens (15-minute expiry) and refresh tokens stored in database-backed refresh session records. The system is not fully stateless: refresh token validity requires a database lookup.

---

## BR-009: MVP Role Permission Matrix

Three roles exist in MVP. The ADMIN role (platform-level super-admin) is out of scope for MVP.

| Permission | WAITER | KITCHEN | MANAGER |
|---|---|---|---|
| View menu (staff view) | ✓ | ✓ | ✓ |
| Open table session | ✓ | — | ✓ |
| Close/cancel table session | ✓ | — | ✓ |
| Force-close session (override) | — | — | ✓ |
| Reopen session (BILL_REQUESTED→ACTIVE) | ✓ | — | ✓ |
| View orders | ✓ | ✓ | ✓ |
| Accept/reject order | — | ✓ | ✓ |
| Start preparing order | — | ✓ | ✓ |
| Mark order ready | — | ✓ | ✓ |
| Cancel order (PLACED or ACCEPTED) | ✓ | — | ✓ |
| Cancel order (PREPARING) | — | — | ✓ |
| Mark order served | ✓ | — | ✓ |
| Acknowledge service request | ✓ | — | ✓ |
| Resolve service request | ✓ | — | ✓ |
| Generate bill | ✓ | — | ✓ |
| View bill | ✓ | — | ✓ |
| Mark bill paid (manual) | ✓ | — | ✓ |
| Void bill | — | — | ✓ |
| Toggle item availability | — | ✓ | ✓ |
| Manage menu (CRUD) | — | — | ✓ |
| Manage staff accounts | — | — | ✓ |
| View restaurant settings | — | — | ✓ |
| Update restaurant settings | — | — | ✓ |
| Manage tables and QR codes | — | — | ✓ |
| View analytics | — | — | ✓ |
| Revoke GuestDevice | ✓ | — | ✓ |
| View active GuestDevice count | ✓ | — | ✓ |
