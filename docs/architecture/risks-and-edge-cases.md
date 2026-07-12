# Orderly — Technical Risks and Edge Cases

---

## Part 1: The 10 Biggest Technical Risks

---

### RISK-001: Snapshot Integrity Under Concurrent Price Changes

**Description:** A customer adds an item to their local cart at ₹250. Before they submit, the admin changes the price to ₹280. The customer submits the order.

**Risk level:** Medium — the customer may be surprised by the price difference.

**Mitigation:** The server reads all item prices from the database at order submission time and uses those values for OrderItem snapshots. The client-side cart price is a display estimate. Server price at submission time is authoritative.

**MVP Decision:** Accept this behavior. In practice, restaurant menus do not change mid-service. A price-confirmation step showing "prices may have changed" can be added in Phase 2 if needed.

---

### RISK-002: Duplicate Orders from Network Retries

**Description:** Customer taps "Place Order." The network is slow. The order is created on the server but the response times out. The client retries.

**Risk level:** High — duplicate kitchen tickets and double billing.

**Mitigation:** The client generates a UUID v4 idempotency key once per logical order submission. The key is reused on all retries for the same submission. The server stores the key on the Order record. A database unique constraint on `(session_id, idempotency_key)` is the definitive guard — the second request returns the existing order response with no new record created and no side effects repeated.

**Important:** This is a database constraint, not a time-windowed TTL. The constraint is permanent for the lifetime of the Order record. Application-level archiving of old session data is a separate maintenance concern.

---

### RISK-003: Stale Guest JWT After Session Closure

**Description:** A session is CLOSED by the waiter. A customer from the previous group still has their guest JWT in localStorage. They attempt to place an order.

**Risk level:** Low — correctly rejected by the server.

**Mitigation:**
- Every guest-protected request validates: JWT valid → GuestDevice exists and not revoked → session is in the required state for the operation.
- An order attempt on a CLOSED session returns 409. The customer's UI shows: "Your session has ended. Scan the QR to begin a new session."
- This is not a security issue — it is an expected UX scenario handled by proper state validation.

---

### RISK-004: WebSocket Reconnection and Missed Events

**Description:** A waiter's device briefly loses WiFi. Three orders arrive during the disconnect. When Socket.IO reconnects, the dashboard shows stale state.

**Risk level:** Medium — operational risk of missed order notifications.

**Mitigation:**
- Socket.IO reconnects automatically with exponential backoff.
- On every `connect` event (initial and reconnect), the client immediately re-fetches current state from the REST API.
- Pattern: `socket.on('connect', () => refetchCurrentState())`.
- REST is the source of truth. Socket.IO events are delivery optimizations that reduce polling — they do not replace the REST state.

---

### RISK-005: Concurrent Bill Generation

**Description:** Two waiters simultaneously tap "Request Bill" for the same session. Two bill records are created.

**Risk level:** Medium — double billing confusion.

**Mitigation:**
- A partial unique index on `(session_id) WHERE state != 'VOIDED'` prevents two non-VOIDED Bill records per session.
- The first request succeeds and transitions the session to BILL_REQUESTED. The second request finds the session already in BILL_REQUESTED and returns 409.
- At the application layer, the bill-generation service checks session state within a transaction before inserting the bill record.

---

### RISK-006: Kitchen Tablet is Offline During Service

**Description:** The KDS tablet loses network during a dinner rush. New orders arrive but are not displayed.

**Risk level:** High — orders are not prepared.

**Mitigation:**
- On reconnect, the KDS re-fetches the full active order queue from `GET /kitchen/orders?state=PLACED,ACCEPTED,PREPARING`.
- In Phase 2: an audio alert sounds on reconnect if unacknowledged orders exist.
- Operational requirement: reliable restaurant WiFi is a prerequisite, documented in the deployment guide.

---

### RISK-007: Session Left Open Overnight

**Description:** A waiter forgets to close Table 3's session at end of service. The next day, new customers scan the QR and find an ACTIVE session from the previous night.

**Risk level:** Medium — billing confusion; customers may see previous session's orders.

**Mitigation:**
- In QR_PLUS_SESSION_CODE mode: the new customers cannot join without the new session code, which is specific to the current session. The previous session's code is unknown to them.
- In QR_ONLY mode: the new customers can join the old session (risk). Mitigation: the manager dashboard flags sessions older than 8 hours in a non-terminal state as "stale." MANAGER force-closes them.
- Phase 2: configurable auto-close after N hours of inactivity.

---

### RISK-008: Database Migration Failures in Production

**Description:** An `ALTER TABLE` migration on a large orders table locks the table and causes order placement failures.

**Risk level:** Medium — operational downtime.

**Mitigation:**
- All migrations reviewed before production application.
- Non-locking patterns for large tables: add nullable column first, backfill in batches, add constraint separately.
- Never run migrations during peak service hours.
- Always take a verified `pg_dump` backup before any production migration.
- Document a rollback procedure per migration.

---

### RISK-009: Cart State Lost on Browser Refresh

**Description:** A customer selects 4 items with modifiers and accidentally refreshes the browser. The client-side cart is lost.

**Risk level:** Low-Medium — frustrating UX, not a data integrity issue.

**Mitigation:** Persist cart state in `localStorage` after every change. On page load, restore cart from `localStorage`. Validate restored items against current availability via the menu API — remove unavailable items and notify the user.

---

### RISK-010: Race Condition on Item Availability Toggle

**Description:** Kitchen staff marks "Butter Chicken" unavailable. Simultaneously, a customer submits an order containing Butter Chicken.

**Risk level:** Low — the order submission validates availability within a database transaction.

**Mitigation:** Item availability is checked inside the same database transaction that creates the Order and OrderItem records. Under PostgreSQL's default READ COMMITTED isolation, the visibility of the availability update depends on whether the toggle transaction committed before the order transaction began its read. In the worst case, the order is accepted with an item that was toggled unavailable a millisecond earlier. The kitchen staff sees the item is unavailable and rejects the order (REJECT transition). This is an acceptable UX edge case. For stricter guarantees, a `SELECT ... FOR SHARE` on the item rows can be added at the cost of contention.

---

## Part 2: The 10 Most Important Edge Cases

---

### EC-001: Customer Scans QR with No Joinable Session

**Behavior:** Backend finds no session in OPEN or ACTIVE state for this table. Response: 404. UI shows: "Your table isn't ready yet. Please ask your waiter to open your session." No error, no confusing technical message.

---

### EC-002: Customer Scans QR During BILL_REQUESTED Session

**Behavior:** Session exists but is BILL_REQUESTED. `POST /auth/guest/join` returns 409 with message "This table's session is being closed. Please ask your waiter." No new GuestDevice is created.

---

### EC-003: Customer Submits Order with an Unavailable Item

**Behavior:** Backend validates all items at order creation time. Returns 422 with `unavailableItems: [{ id, name }]`. Frontend shows: "Some items in your order are no longer available: [Butter Chicken]. Please remove them from your cart and try again." Cart is not cleared — only the unavailable items should be removed.

---

### EC-004: Required Modifier Group with No Available Options

**Behavior:** If all options in a required modifier group are unavailable, the item effectively cannot be ordered. The admin dashboard should warn MANAGER of this state. The customer UI detects this condition (via the menu API response) and displays the item as "Unavailable" even if `MenuItem.is_available = true`.

---

### EC-005: Kitchen Rejects an Order

**Behavior:** Order transitions PLACED → REJECTED. Waiter receives real-time notification. Customer's UI shows: "Your order was rejected. Please contact your waiter." The rejected order's subtotal is excluded from the bill computation.

---

### EC-006: Customer Requests Bill, Then Wants More Items

**Behavior:** Session is BILL_REQUESTED. New order placement returns 409: "Your bill has been requested. Please ask your waiter to reopen your session." Waiter calls `POST /table-sessions/{id}/reopen`: current Bill is VOIDED, session returns to ACTIVE. Customer can now place new orders. When bill is requested again, a new Bill is generated including the new orders.

---

### EC-007: Two Devices Submit Orders at the Same Moment

**Behavior:** Expected and supported. Each device has its own cart and submits independently. Both orders appear as separate tickets on the KDS. Both are included in the bill. The customer UI confirms "Your order has been placed" (not "the table's order"). This is correct — each device ordered independently.

---

### EC-008: Waiter Tries to Close a Session with Outstanding PLACED Orders

**Behavior:** `POST /table-sessions/{id}/close` validates that no orders are in PLACED or PREPARING state. If any exist, returns 422: "Cannot close session: orders are still pending kitchen confirmation." The waiter must resolve outstanding orders first. MANAGER can use `POST /table-sessions/{id}/force-close` with a mandatory reason to bypass this check.

---

### EC-009: Admin Changes Tax Rate While a Session is Open

**Behavior:** The tax rate change affects no currently open bills. The bill snapshots the rate at bill generation time. If a session was open when the rate changed and the bill is generated after the change, the new rate applies. This mirrors real-world tax rule handling and is documented as a business rule (BR-005.3).

---

### EC-010: Staff Account Deactivated While Logged In

**Behavior:** On account deactivation via `POST /admin/staff/{id}/deactivate`, all active `StaffRefreshSession` records for that user are immediately revoked. The staff member's current access token (15-minute expiry) will stop working at its natural expiry. Any refresh attempt returns 401. The staff member is effectively locked out within 15 minutes of deactivation, or immediately if they attempt a refresh.
