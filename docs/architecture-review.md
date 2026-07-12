# Orderly — Architecture Review (Part 1 of 2)

---

## 1. Critical Architectural Issues

---

**CI-001: Guest JWT Has No Refresh Mechanism**
- **Problem:** Guest JWT is 12 hours. If it expires mid-meal (edge case: long-stay tables, overnight sessions flagged as stale), the customer hits 401. The documented fix is to re-scan the QR and re-join, which creates a *new* GuestDevice record. Previous orders remain on the bill (associated with old GuestDevice), but the customer's UI context is reset. There is no silent token refresh for guests. For the 12-hour window this is low risk, but the `last_seen_at` field on GuestDevice is documented as "optionally updated" — if it is not consistently updated, stale device detection is unreliable.
- **Affected docs:** domain-model.md, ADR-005, risks-and-edge-cases.md
- **Fix:** Either consistently update `last_seen_at` on every authenticated guest request, or remove the field and its stale-detection purpose entirely. Don't leave it optional.
- **Blocks implementation:** No
- **Priority:** Medium

---

**CI-002: `ACTIVE → CLOSED` Force-Close Skips Billing — No Bill Audit Trail**
- **Problem:** State machine documents `ACTIVE → CLOSED` (MANAGER force-close) with the side effect "any open Bill voided; reason recorded." But the state machine side-effect table says "Session closed; any open Bill voided" — there is no Payment record created, no CAPTURED state, no financial record of what happened. A manager can silently close a table with served orders and zero financial trace of why it was closed without billing.
- **Affected docs:** state-machines.md, api-design.md, business-rules.md
- **Fix:** Force-close must require that: (a) all orders are in terminal states (SERVED, CANCELLED, REJECTED), or (b) a bill was already PAID. If orders exist but no bill was paid, force-close should generate an audit record (e.g. `OrderStatusHistory` or a `SessionAuditEvent`) with the mandatory reason, not silently void a bill.
- **Blocks implementation:** No, but creates a financial audit gap
- **Priority:** High

---

**CI-003: Concurrent `OPEN → ACTIVE` Race on First Guest Join**
- **Problem:** The partial unique index covers `(table_id) WHERE state IN ('OPEN','ACTIVE','BILL_REQUESTED')` and correctly prevents two sessions. The OPEN→ACTIVE transition is documented as atomic. However, if two devices scan the QR simultaneously and both hit `POST /auth/guest/join` before either transaction commits, PostgreSQL's READ COMMITTED isolation allows both to read the OPEN state and both attempt the transition. Only one will win (the unique index on session state will not help here since both are transitioning the *same* session row). The second transaction will block on the row lock, then re-read ACTIVE — and should proceed as an additional join. This is likely fine, but the documentation doesn't specify that the join service must use `SELECT ... FOR UPDATE` on the session row to serialize concurrent first-joins. Without explicit row locking, there is a theoretical window for a double GuestDevice creation on the same transition.
- **Affected docs:** domain-model.md, state-machines.md, risks-and-edge-cases.md
- **Fix:** Document that the `POST /auth/guest/join` handler acquires a `SELECT ... FOR UPDATE` lock on the `TableSession` row within the transaction before reading its state. This serializes concurrent joins correctly.
- **Blocks implementation:** Yes — this must be explicit in the implementation
- **Priority:** Critical

---

**CI-004: `POST /table-sessions/{id}/close` Business Rule Conflict**
- **Problem:** The API documents that `/close` validates "no orders in PLACED or PREPARING state" and returns 422. But the state machine only allows `BILL_REQUESTED → CLOSED` (via mark-paid) and `ACTIVE → CLOSED` (force-close, MANAGER only). There is no documented `ACTIVE → CLOSED` path for a WAITER via `/close`. The `/close` endpoint would require session to be in `BILL_REQUESTED` state (which is already handled by `mark-paid`). This makes the `/close` endpoint semantically redundant with `mark-paid`, or it operates on a state transition that the state machine does not define.
- **Affected docs:** api-design.md, state-machines.md
- **Fix:** Remove the `/close` endpoint or clarify that it only applies to OPEN sessions (equivalent to `/cancel`). The actual closing of a BILL_REQUESTED session is handled exclusively by `mark-paid`. Force-close (ACTIVE → CLOSED, MANAGER only) is a separate endpoint already defined.
- **Blocks implementation:** Yes — endpoint semantics are ambiguous
- **Priority:** High

---

**CI-005: `ServiceRequest` of Type `BILL` Has Dual Responsibility**
- **Problem:** `POST /service-requests { type: "BILL" }` does two distinct things: (1) creates a `ServiceRequest` entity and (2) generates a `Bill` and transitions the session state. These are fundamentally different concerns bundled into one endpoint. The ServiceRequest state machine (PENDING → ACKNOWLEDGED → RESOLVED) has no meaning for a BILL request — a bill is not "acknowledged" or "resolved," it is paid. The BILL ServiceRequest either needs its own lifecycle or should not be a ServiceRequest at all.
- **Affected docs:** api-design.md, state-machines.md, domain-model.md, business-rules.md
- **Fix:** Either (a) introduce a dedicated `POST /bills/generate` endpoint that takes `session_id` and triggers bill generation + session transition, and keep ServiceRequests only for ASSISTANCE type; or (b) explicitly exempt BILL-type ServiceRequests from the PENDING/ACKNOWLEDGED/RESOLVED lifecycle and document that they auto-resolve on payment.
- **Blocks implementation:** No, but causes confusion during implementation
- **Priority:** High

---

**CI-006: `OrderStatusHistory.changed_by` Is Nullable for Customer Transitions but Not Documented as Such**
- **Problem:** The schema shows `changed_by FK` referencing StaffUser. Orders are created by GuestDevices (customers), not StaffUsers. The `[*] → PLACED` transition is customer-triggered. `changed_by` must be nullable for this transition, but the domain model does not say it is nullable — it says "nullable for customer-triggered transitions" only in the description, not in the schema field definition. Any non-null constraint in the actual DB migration will break order placement.
- **Affected docs:** domain-model.md
- **Fix:** Mark `changed_by` explicitly as `nullable` in the schema definition table. Add a second FK reference `guest_device_id` (also nullable) for customer-triggered transitions, so the audit trail records which device placed the order.
- **Blocks implementation:** Yes
- **Priority:** Critical

---

**CI-007: No Restaurant-Level Mode Configuration Endpoint**
- **Problem:** The mode (`QR_ONLY` vs `QR_PLUS_SESSION_CODE`) is described as "a per-restaurant configuration, configurable by MANAGER." The `PUT /admin/restaurant` endpoint updates `name`, `tax_rate`, and `service_charge_rate`. The `qr_mode` field is not listed in the Restaurant entity in domain-model.md and is not in the `PUT /admin/restaurant` request body. There is no place in the schema or API to store or change this setting.
- **Affected docs:** domain-model.md, api-design.md, ADR-006
- **Fix:** Add `qr_mode` (enum: QR_ONLY | QR_PLUS_SESSION_CODE) to the `Restaurant` entity and include it in `GET/PUT /admin/restaurant`. Also add it to the ERD.
- **Blocks implementation:** Yes
- **Priority:** Critical

---

**CI-008: Socket.IO Horizontal Scaling Leaves a Documented Gap**
- **Problem:** Container design acknowledges "If multiple API server instances are required, Socket.IO can be scaled using the Redis adapter. Redis is NOT added in MVP." But the deployment diagram shows a single VPS with Docker Compose. If the VPS is restarted or the API container crashes and restarts, Socket.IO loses all in-memory room membership. Clients will reconnect and re-fetch REST (by design), but there is no documented mechanism to handle events emitted *during* the crash window. This is acceptable for MVP but should be explicitly stated as a known operational gap.
- **Affected docs:** container-design.md, ADR-003
- **Fix:** Add a note to risks-and-edge-cases.md: "API process restart drops all Socket.IO connections. Clients reconnect automatically (Socket.IO built-in). Events emitted during the crash window are lost. REST re-fetch on reconnect recovers state. This is acceptable for MVP single-server deployment."
- **Blocks implementation:** No
- **Priority:** Low

---

## 2. Missing Business Rules

---

**MBR-001: Waiter Changes the Table Assignment of an Active Session**
- A customer sits at Table 5, a session is opened, they join. The waiter realises the table is wrong and needs to move the group to Table 8. There is no documented `PATCH /table-sessions/{id}` or "transfer" operation. The only resolution is: force-close Table 5's session (losing order history) and open a new session at Table 8. This is a real restaurant scenario with no defined workflow.
- **Priority:** Medium

**MBR-002: What Happens to PLACED Orders When a Session Is Force-Closed**
- `ACTIVE → CLOSED` (force-close) documents "any open Bill voided; reason recorded." It does not state what happens to orders in PLACED, ACCEPTED, or PREPARING state. Do they auto-cancel? Remain in their state forever with no session? The kitchen would keep preparing orphaned orders.
- **Priority:** Critical

**MBR-003: Kitchen Rejects an Order — Customer Notification Content**
- EC-005 says "Customer's UI shows: 'Your order was rejected. Please contact your waiter.'" But the OrderStatusHistory `reason` field (why the kitchen rejected) is never surfaced to the customer. Customers cannot act on a rejection without knowing what was rejected and why. No business rule specifies whether the rejection reason is visible to the customer or only to staff.
- **Priority:** Medium

**MBR-004: Multiple Simultaneous BILL ServiceRequests from Different Devices**
- BR-007.4 allows multiple simultaneous service requests. A customer from Device A and a customer from Device B both tap "Request Bill" simultaneously. The first creates the Bill and transitions to BILL_REQUESTED. The second finds the session already in BILL_REQUESTED and returns 409 per BR-001.5/BR-005.6. But a BILL ServiceRequest was also created for Device B in the PENDING state. That dangling ServiceRequest has no resolution path — the waiter will see two bill requests but only one bill. No business rule covers this.
- **Priority:** Medium

**MBR-005: Menu Category `is_visible = false` Behaviour on Active Orders**
- BR-006 covers item availability but not category visibility. If a manager hides an entire category while customers have active orders containing items from that category, what happens? The items are still on the bill (snapshotted), but are they visible on the customer's order tracking screen? No rule covers this.
- **Priority:** Low

**MBR-006: What Does "Reopen" Do to an Already-PLACED Order in BILL_REQUESTED State**
- When the session is BILL_REQUESTED, no new orders are allowed. If the waiter reopens the session (BILL_REQUESTED → ACTIVE), the Bill is VOIDED. But if any orders were placed between the original ACTIVE state and BILL_REQUESTED, and one of those is still in PLACED state (kitchen hasn't acted yet), reopening is silently allowed. No rule validates order state before reopen. A PLACED order from before the bill request is now "active" again in a session that was supposed to be settling — but the kitchen may not notice.
- **Priority:** Medium

**MBR-007: Tax Rate of Zero**
- If `tax_rate = 0` and `service_charge_rate = 0`, the Bill total equals the subtotal. This is valid, but no business rule states the valid range for these rates. A manager could set `tax_rate = 500` (500%). No validation range is documented.
- **Priority:** Low

**MBR-008: Staff Member Manages Their Own Account**
- A MANAGER could theoretically call `PUT /admin/staff/{id}` with their own `id` to change their own role to WAITER, or `POST /admin/staff/{id}/deactivate` to deactivate themselves. No business rule prevents self-modification or self-deactivation.
- **Priority:** Medium

---

## 3. Missing Edge Cases

---

**EC-011: Two Waiters Press "Mark Served" on the Same Order Simultaneously**
- The Order state machine has no guard against concurrent READY → SERVED transitions. Both waiters call `POST /orders/{id}/mark-served`. The second request hits an order already in SERVED state. The state machine says "terminal states cannot transition" — but the response code for this scenario is unspecified. Should it return 409? 200 (idempotent)? The API design does not cover this.

**EC-012: Kitchen Taps REJECT While Waiter Is Tapping CANCEL on the Same PLACED Order**
- Two concurrent state transitions on the same order from different actors. PostgreSQL row locking will serialize them, but the "loser" transaction gets an unexpected current state. The response to the losing actor is unspecified. Does the WAITER's cancel return 409 with "order already rejected"? The API must define conflict responses for all state transition endpoints.

**EC-013: Manager Edits a MenuItem's Name While It Is in an Active Order**
- An order is in PLACED state. The manager renames "Butter Chicken" to "Chicken Makhani." The OrderItem already has `item_name_snapshot = "Butter Chicken"`. The KDS displays the live menu name or the snapshot? The KDS fetches from `GET /kitchen/orders` — does that return `item_name_snapshot` or `MenuItem.name`? If it returns live name, the kitchen sees a different name than what was ordered.

**EC-014: QR Code Rotated (`POST /tables/{id}/rotate-qr`) During an Active Session**
- A manager rotates the QR token for Table 7 while a session is ACTIVE. The old QR URLs embedded in customers' browsers are now invalid `qr_token` values. Existing GuestDevices are unaffected (they already have JWTs). But if a new customer at the same table scans the old printed QR (which hasn't been replaced yet), they get a 404. No flow covers QR rotation during an active session.

**EC-015: Customer Clears localStorage Mid-Session**
- The customer has a guest JWT in localStorage. They clear browser storage. The guest JWT is gone. The GuestDevice record exists on the server. The customer rescans the QR → `POST /auth/guest/join` → a new GuestDevice is created. They can now see the menu but their previous order tracking is gone (different GuestDevice). Their previous orders are still on the bill. No edge case documentation covers this UX gap.

**EC-016: Stale Browser Tab from Previous Session**
- A customer places an order. They leave. The session is CLOSED. Hours later, they open the same browser tab (which still has the old guest JWT in localStorage). The tab re-connects Socket.IO. The server validates the JWT (still cryptographically valid if within 12 hours) and checks GuestDevice — not revoked. The tab joins the session room. But the session is CLOSED. All operations return 409. The customer sees a confusing UI state. No recovery flow is documented.

**EC-017: Waiter Opens Session for Wrong Table**
- A waiter opens a session for Table 5 but the customers are at Table 7. In QR_ONLY mode, the customers scan Table 7's QR and get "no joinable session" (404). No mechanism for the waiter to move an OPEN session to a different table. The only fix is to cancel the Table 5 session and open a new one for Table 7.

**EC-018: GuestDevice Revoked While a Socket.IO Event Is In-Flight**
- A waiter revokes a GuestDevice. Simultaneously, the server emits an `order.state_changed` event to the session room (which includes the revoked device's socket). The revocation closes the socket with error 4401. But the in-flight event may or may not have been delivered before the disconnect. The client may briefly render an update before being kicked. This is cosmetic but unspecified.

**EC-019: Bill Generated with Zero Non-Cancelled Orders**
- All orders in a session were cancelled or rejected. A customer requests the bill. `POST /service-requests { type: "BILL" }` triggers bill generation from "all non-cancelled, non-rejected orders." Result: subtotal = 0, tax = 0, total = 0. Is a zero-total bill valid? Should it transition the session to BILL_REQUESTED? Can the waiter mark a ₹0 bill as paid? No business rule covers this.

**EC-020: Duplicate Socket.IO Event Delivery on Reconnect**
- Socket.IO's `connect` event fires on reconnect. The client re-fetches REST state. But if the server emits an event just before the client disconnects, and then the client reconnects and re-fetches, it may apply the same state update twice (once from the in-flight event, once from the REST re-fetch). For idempotent state replacements (e.g. "order is now ACCEPTED"), this is fine. For list updates (e.g. appending a new order card to the KDS), double-rendering is possible without deduplication logic on the client.
# Orderly — Architecture Review (Part 2 of 2)

---

## 4. Domain Model Review

---

**DM-001: `Payment` Entity Is Redundant in MVP**
- In MVP, `Payment.provider` is always "MANUAL" and `Payment.state` transitions are CREATED → CAPTURED or VOIDED. This is a one-to-one relationship with `Bill` that carries one enum value. The Payment entity exists to support Phase 2 (online payments), which is correct design, but the MVP complexity cost is a second entity with its own state machine that is always in lock-step with the Bill. The implementation must remember to create a Payment record every time a Bill is generated. If it's forgotten, `mark-paid` will fail when trying to transition `Payment.state`. This is a silent coupling that is not enforced by the schema — there's no FK guarantee that a Bill always has a Payment.
- **Fix:** Either add a `NOT NULL` FK from Bill to Payment at the DB schema level (created atomically with the bill), or explicitly document "Bill generation always creates a Payment record atomically."
- **Priority:** High

**DM-002: `ModifierGroup` Cannot Express Real-World Modifier Complexity**
- `min_selections` and `max_selections` fields are present, but `is_required` is a separate boolean. There is an ambiguity: if `is_required = true` but `min_selections = 0`, what does that mean? If `is_required = false` but `min_selections = 1`, is it required? The two fields partially overlap. A single `min_selections >= 1` already implies required. Having both fields creates an inconsistency surface.
- **Fix:** Remove `is_required`. A group is required if and only if `min_selections >= 1`. Simplifies validation to one source of truth.
- **Priority:** Medium

**DM-003: `RestaurantTable.is_active` Has No Documented Effect on Session Creation**
- The `is_active` flag on RestaurantTable is documented as "whether the table is currently in service." But no business rule states that `POST /table-sessions` rejects a session creation for an inactive table. If staff can open a session on a deactivated table, the flag is cosmetic. If they cannot, the rule is missing.
- **Fix:** Add to business rules: "A session cannot be opened on a table where `is_active = false`. Returns 422."
- **Priority:** Medium

**DM-004: `GuestDevice.display_name` Is Optional But the UI Uses It for Nothing Trackable**
- Customers can set a display name (e.g. "Priya"). The OrderStatusHistory tracks `changed_by` as a StaffUser FK. Orders are associated with `guest_device_id`, not a name. In the MVP there is no per-customer bill splitting, no per-device order view on the waiter dashboard. The display_name has no functional use in any documented flow. It exists for future Phase 3 (individual diner tracking) but is implemented in MVP. This is unnecessary scope.
- **Fix:** Defer `display_name` to Phase 3 along with individual diner tracking. Simplifies the join form for customers.
- **Priority:** Low

**DM-005: `Order.subtotal_snapshot` Is Derivable**
- `Order.subtotal_snapshot` stores the sum of `(unit_price_snapshot + modifier_extra_price_snapshots) × quantity` across all OrderItems. This is computable from `OrderItem` and `OrderItemModifier` records at any time. Storing it as a denormalised snapshot creates a consistency risk: if the bill computation re-derives the subtotal from items and the stored snapshot differs (due to a bug), there are two conflicting numbers. The Bill's `subtotal` is computed from `subtotal_snapshot` values — making the error propagate silently.
- **Fix:** Either remove `Order.subtotal_snapshot` and always compute from items (single source of truth), or add a DB-level check constraint that validates it on write. Document which value is authoritative.
- **Priority:** Medium

**DM-006: `ServiceRequest` Has No Foreign Key to `RestaurantTable`**
- A `ServiceRequest` is associated with a `TableSession` via `session_id`. The waiter dashboard notification says "Table 7 — Bill Requested." The table label must be retrieved by joining `ServiceRequest → TableSession → RestaurantTable`. This is a three-table join every time the waiter dashboard loads notifications. Not a blocking issue, but the real-time event payload `{ type, tableLabel, sessionId }` delivers `tableLabel` — it must be populated server-side at emit time by performing that join. If the join is not performed, the event payload is incomplete.
- **Fix:** Document the join requirement explicitly. Alternatively, denormalise `table_label` into the `ServiceRequest` record at creation time (acceptable for an immutable label).
- **Priority:** Low

---

## 5. State Machine Review

---

**SM-001: Order State Machine Has No Timeout or Escalation**
- An order in PLACED state can sit there indefinitely if the kitchen never acts on it. There is no timer, no escalation to the waiter, no auto-rejection after N minutes. In a real restaurant, an un-acknowledged order for 10+ minutes is a failure. The state machine has no mechanism to surface this. RISK-006 addresses kitchen tablet offline but not kitchen inaction.
- **Fix:** Phase 2 feature: configurable alert threshold. For MVP, document it explicitly as a known gap and add a "time in current state" display to the KDS (already partially done via elapsed time display).
- **Priority:** Medium

**SM-002: `BILL_REQUESTED → ACTIVE` (Reopen) Has No Permission Check on Bill State**
- `POST /table-sessions/{id}/reopen` is documented as: "Voids current Bill (GENERATED → VOIDED), Session → ACTIVE." But what if the Bill is already PAID? A paid Bill is terminal. The state machine says PAID → terminal. Can a WAITER call reopen on a session that somehow has a PAID Bill? The session would be in CLOSED state (since mark-paid closes it), so reopen would fail on session state validation. But the session state check and the bill state check are separate — if there's any scenario where Bill = PAID but Session ≠ CLOSED (a bug, transaction failure), reopen would try to void a PAID bill. The state machine should explicitly guard: "reopen is only valid when Bill.state = GENERATED."
- **Priority:** Medium

**SM-003: `ServiceRequest` BILL Type Entering Terminal State**
- A BILL-type ServiceRequest is created → session transitions → bill generated → waiter marks paid → session closes. The BILL ServiceRequest is still in PENDING or ACKNOWLEDGED state. There is no transition that resolves it when the bill is paid. Staff dashboards will continue showing a resolved-in-practice request as unresolved. The ServiceRequest state machine has no automatic resolution trigger linked to payment confirmation.
- **Fix:** `POST /bills/{id}/mark-paid` should auto-resolve any PENDING/ACKNOWLEDGED BILL-type ServiceRequests in that session within the same transaction.
- **Priority:** High

**SM-004: `CANCELLED` vs `REJECTED` Order — Bill Computation Treatment Is Identical but Semantics Differ**
- Both CANCELLED and REJECTED orders are excluded from the bill. But REJECTED means the kitchen could not fulfill it — the customer never received it. CANCELLED means staff stopped it. In a real operation, a kitchen rejection of a partly-prepared item may warrant a different operational response (manager discount, note to customer) vs. a pre-prep waiter cancellation. The state machine collapses both into identical billing treatment. No hook exists for a manager to review rejections separately from cancellations in analytics.
- **Priority:** Low (Phase 2 analytics concern)

**SM-005: No Transition from `OPEN` to `BILL_REQUESTED`**
- Documented invalid transitions include "OPEN → BILL_REQUESTED or CLOSED (must reach ACTIVE first)." But the documented path from ACTIVE to BILL_REQUESTED is triggered by a customer or waiter. In OPEN state, no customers have joined, so no customer can trigger it. The waiter cannot trigger BILL_REQUESTED without a customer (no bill to generate — no orders). This invalid transition is impossible in practice, but its impossibility is not grounded in data (no orders exist on an OPEN session) — it is only enforced by state guard. If a waiter calls `POST /service-requests { type: "BILL" }` on an OPEN session, the rule that blocks it is "session must be ACTIVE" from BR-007.1. This cross-document dependency is never made explicit.
- **Priority:** Low (documentation gap only)

---

## 6. API Review

---

**AR-001: `GET /orders?session_id=` Requires Staff Auth But Customer Needs Order List**
- The customer needs to see their orders to track status. The API table says `GET /orders?session_id=` requires Staff auth. Customer order tracking is done via Socket.IO events, not by polling this endpoint. But if a customer reconnects after a socket drop (and re-fetches REST), they need to GET their orders. The `GET /orders/{id}` endpoint allows Guest token for "own order," but there's no way for a customer to list all orders for their session. They would need to track order IDs client-side in localStorage. If localStorage is cleared, they lose tracking. A `GET /orders?session_id=` with Guest token should be permitted.
- **Priority:** High

**AR-002: `DELETE` Endpoints for Modifier Groups and Options Have No Soft-Delete Guard**
- `DELETE /admin/modifier-groups/{id}` and `DELETE /admin/modifier-options/{id}` are hard-delete endpoints. If a modifier group is deleted after orders have been placed that reference those modifier options (via `OrderItemModifier.modifier_option_id`), the FK will either cascade-delete the snapshot records or fail with a constraint violation. The domain model says MenuItem "cannot be hard-deleted if they appear in historical OrderItems" but no equivalent rule is stated for ModifierGroup or ModifierOption.
- **Fix:** Add: "ModifierGroup and ModifierOption records that appear in any OrderItemModifier cannot be hard-deleted. Soft-delete (set `is_available = false`) should be used instead. Returns 409 if deletion is attempted with existing order references."
- **Priority:** Critical

**AR-003: `PUT /tables/{id}` Has No Guard Against Label Changes During Active Session**
- A manager changes Table 7's label to "Terrace 7" mid-session. All real-time events emitted after this point will say "Terrace 7." Existing waiter dashboard cards may still show "Table 7" until refreshed. The bill was generated before the rename — the bill has no `table_label_snapshot`. The domain model does not snapshot the table label on any child entity. Inconsistent labels across the session lifecycle are possible.
- **Priority:** Low

**AR-004: No Pagination on `GET /kitchen/orders`**
- `GET /kitchen/orders?state=PLACED,ACCEPTED,PREPARING` has no documented pagination. For a restaurant with 300 tables and a dinner rush, this could return hundreds of orders in one response. The API design includes pagination in the standard response envelope but this endpoint is not marked as paginated.
- **Priority:** Medium

**AR-005: `POST /orders/{id}/cancel` Has No Request Body for Reason**
- Business rules state MANAGER must provide a mandatory reason for PREPARING-state cancellations. The API endpoint `POST /orders/{id}/cancel` has no documented request body. If no body is specified, the mandatory reason for PREPARING cancellations cannot be transmitted or stored in `OrderStatusHistory`.
- **Fix:** Document request body: `{ "reason": "string" }` where `reason` is required when the current order state is PREPARING.
- **Priority:** High

**AR-006: `GET /bills?session_id=` Returns "Current Non-VOIDED Bill" But Multiple Exist in History**
- The endpoint description says "Get current non-VOIDED bill for a session." The partial unique index guarantees at most one non-VOIDED bill exists at a time, so the query result is always 0 or 1 records. However, the endpoint filter `?session_id=` with no state filter would return all bills (VOIDED + current) unless the server applies the `state != 'VOIDED'` filter by default. This filter must be applied server-side and documented explicitly, or the client must always pass `?state=GENERATED` to avoid seeing historical voided bills.
- **Priority:** Medium

**AR-007: No Endpoint to View All Sessions for a Table (History)**
- `GET /table-sessions?table_id=&state=` can filter by state. But for a manager reviewing Table 7's occupancy history for the day, they need all sessions regardless of state. The `state=` filter is not documented as optional. If it is required, historical reporting is blocked.
- **Priority:** Low

**AR-008: HTTP 200 vs 201 on Duplicate Idempotency Key**
- `POST /orders` returns 201 on new order creation and 200 on duplicate key (returning existing order). This is correct REST practice. But the response schema for 200 (duplicate) is not specified. Does it return the full order object or just `{ order_id, state }`? Clients need to handle both response shapes identically.
- **Priority:** Low

---

## 7. Security Review

---

**SR-001: Guest JWT Stored in `localStorage` Is XSS-Accessible**
- ADR-005 acknowledges this: "Guest tokens in localStorage are accessible to page JavaScript. Acceptable — XSS mitigation via CSP." CSP is listed as a mitigation (TH-009), but the CSP policy is never specified (which directives, which allowed sources). "Configure CSP headers" is not a mitigation — the actual policy is. If the CSP is misconfigured or too permissive (common), the XSS mitigation fails and guest JWT theft enables session hijacking (placing orders on another customer's table, viewing their bill).
- **Fix:** Document the minimum required CSP policy: `default-src 'self'; script-src 'self'; connect-src 'self' wss://; img-src 'self' data:; style-src 'self' 'unsafe-inline'`. Evaluate whether guest tokens can be stored in sessionStorage instead (cleared on tab close, still JS-accessible but shorter window).
- **Priority:** High

**SR-002: Rate Limiting Is IP-Based — Shared NAT Bypasses or Blocks Legitimate Users**
- All rate limits are documented as "per IP." In a restaurant setting, all customer devices share the same NAT IP (the restaurant's WiFi router). Rate limiting guest joins at 5/15min/IP means the 6th customer at the same table (same IP) is blocked. Rate limiting order placement "per GuestDevice" is correct, but the "per session" limit is also effectively per-IP in a single-table scenario.
- **Fix:** Ensure guest join rate limiting is per `(IP + qr_token)` or per `session_id`, not just per IP. For order placement, the per-GuestDevice limit is correct and sufficient; the per-session limit should be a separate high-water guard, not a per-IP guard.
- **Priority:** High

**SR-003: `session_join_secret_hash` Uses bcrypt**
- ADR-006 documents: "server stores `session_join_secret_hash = bcrypt_hash(session_code)`." A 4–6 character alphanumeric code has ~38M combinations for 6 chars (62^6). bcrypt with cost 12 takes ~300ms per verification. At 5 attempts per 15 minutes per IP, online brute force is impractical. However, bcrypt is designed for passwords (long secrets with high entropy per character) — for a short numeric/alphanumeric code, the work factor is the only real defense. HMAC-SHA256 with a server-side secret would be faster to compute and equally secure against offline attacks (the hash is never exposed). The bcrypt choice is not wrong, but the cost/benefit is questionable for a 4-digit code.
- **Priority:** Low (informational, not a blocking issue)

**SR-004: No HTTPS Enforcement Documented for Socket.IO**
- The container design shows `WSS` (WebSocket Secure) from client to Nginx. Nginx terminates TLS and proxies to the API over plain `WS`. If the Nginx → API link is on the same host (Docker network), plain WS is acceptable. But this must be enforced by Nginx config — if Nginx is misconfigured to also accept plain WS from external clients, Socket.IO connections could be unencrypted. The Nginx config is not in the repository yet and its WebSocket proxy directives are undocumented.
- **Fix:** Add minimum Nginx config to docs: `proxy_set_header Upgrade $http_upgrade; proxy_set_header Connection "upgrade"; proxy_pass http://api:3000;` with HTTP-to-HTTPS redirect enforced.
- **Priority:** Medium

**SR-005: Refresh Token Cookie — `Secure` Flag Not Mentioned**
- ADR-005 documents `httpOnly`, `SameSite=Strict` for the refresh token cookie. The `Secure` flag (cookie only sent over HTTPS) is not mentioned. Without `Secure`, the refresh token cookie could be transmitted over plain HTTP (e.g. during the Certbot challenge period or a misconfigured HTTP endpoint). The `Secure` flag is not optional for a credential cookie.
- **Fix:** Add `Secure` to the documented cookie attributes. All three must be present: `httpOnly; SameSite=Strict; Secure`.
- **Priority:** High

**SR-006: No Documented Token Signing Key Rotation Strategy**
- The JWT signing secret is in an environment variable. If the secret is compromised, all outstanding access tokens (up to 15 min) and all guest JWTs (up to 12 hours) must be invalidated. For staff tokens, the database-backed refresh sessions provide revocation. For guest tokens, revocation requires revoking every GuestDevice. There is no documented procedure for rotating the JWT signing key and its impact on live sessions.
- **Priority:** Medium

**SR-007: IDOR on Guest Orders — `GET /orders/{id}` with Guest Token**
- The API states: `GET /orders/{id}` allows "Guest token (own order) or Staff." "Own order" means the order's `guest_device_id` matches the JWT's `sub`. But the order is also associated with a `session_id`. A guest could brute-force order UUIDs (UUIDs are not sequential, so this is impractical, but) the authorization check described is device-level, not session-level. A GuestDevice from Session A should not be able to view orders from Session B even if they know the UUID. The documented check must include: order's `session_id` matches JWT's `sessionId` claim.
- **Priority:** High

---

## 8. Operational Review

---

**OR-001: 300-Table Restaurant — Single In-Process Socket.IO**
- A 300-table restaurant with full occupancy: ~600–900 customers + ~15 waiters + ~5 kitchen staff = ~920 concurrent Socket.IO connections. Each connection is in a room. Every order event emits to kitchen room + waiter room. At dinner rush with 200 simultaneous orders, the server emits 400+ events/minute to rooms with 15+ members each. This is manageable for a single Node.js process, but the API server handles REST and Socket.IO in the same event loop. A burst of order placements (REST, DB transactions) and simultaneous event emissions is a realistic load pattern that has no load test baseline documented.
- **Fix:** The roadmap includes a k6/autocannon load test in Milestone 1.10. Document target RPS and p99 latency expectations before running the test, so the test has a pass/fail criteria.
- **Priority:** Medium

**OR-002: Restaurant Closes With ACTIVE Sessions**
- At end-of-service, there may be 5 tables in ACTIVE state with pending orders. No business rule defines an "end of service" mode. The manager must manually force-close each session. For 40 tables, this is manageable. For 300 tables, it is not. No "close all active sessions" endpoint exists.
- **Fix:** Add `POST /table-sessions/close-all` (MANAGER only) that force-closes all ACTIVE sessions at once with a mandatory `reason`, voiding any GENERATED bills and recording the action. Or define an "end of service" as marking all sessions stale via the 8-hour flag and processing them in bulk.
- **Priority:** Medium

**OR-003: Internet Outage — Customer Cannot Place Orders**
- If the restaurant's internet goes down, the API is unreachable. Customers cannot place orders. Waiters lose dashboard visibility. Kitchen loses KDS. The entire system depends on internet connectivity with no offline fallback. This is documented nowhere as an operational risk or SLA assumption. For the vision's goal of "never removing staff from the process," staff cannot fall back to paper tickets without knowing the current state.
- **Fix:** Add to risks-and-edge-cases.md: "Orderly requires stable internet connectivity. Internet outage results in full system unavailability. Recommended mitigation: restaurant maintains a 4G backup connection for the API server and has a paper-based fallback procedure for orders during outages."
- **Priority:** Medium

**OR-004: KDS Tablet Restarts During a Preparing Order**
- RISK-006 covers network offline with REST re-fetch on reconnect. But if the KDS tablet restarts and staff had visually acknowledged an order (ACCEPTED state) without tapping the UI (e.g. the order was accepted automatically by the previous cook and the new cook sees only the ACCEPTED state), the elapsed time display is the only indicator of urgency. There is no audio alert on reconnect documented for MVP (it's listed as Phase 2). A visual-only KDS in a noisy kitchen is a real operational risk.
- **Priority:** Medium (Phase 2 feature gap documented, but gap itself is not acknowledged as a risk)

**OR-005: Printer Unavailability — No Fallback for QR Codes**
- The only way to get QR codes to tables is via `GET /tables/{id}/qr` (PNG download) and physical printing. If the printer is unavailable, tables cannot receive QR codes. There is no mechanism to display QR codes on a staff device (e.g. a "show QR on screen" flow in the waiter dashboard) as a fallback.
- **Priority:** Low

---

## 9. Product Review

---

**PR-001: `ServiceRequest.ASSISTANCE` Is Underspecified**
- An ASSISTANCE request is "the customer needs help." The waiter receives a notification. The waiter acknowledges it. Then resolves it. But what kind of help? The ServiceRequest has no `notes` field. A customer requesting help because a child spilled water needs different attention than a customer who wants to ask about allergens. The entity has no content.
- **Fix:** Add an optional `notes` field to `ServiceRequest`. The customer can type a brief reason (max 140 chars).

**PR-002: No Way for Customers to View Their Own Order History Within a Session**
- The customer flow shows order tracking per-order. But if a customer placed three rounds of orders and wants to see everything they've ordered (to check before the bill arrives), there is no "view all my session orders" screen documented. The bill shows this, but only after requesting the bill — which blocks further ordering.
- **Fix:** Add a "My Orders" tab to the customer UI that lists all orders placed by any device in the session, with their current states. This data is available from the session room's Socket.IO events plus a REST call.

**PR-003: Menu Search Is Listed as a Customer Feature But Has No API Backing**
- User-flows.md documents: "Customer browses menu — views categories, filters (veg/non-veg/vegan/gluten-free), searches items." The `GET /menu/{slug}/items?search=butter` query parameter is listed in the API. But the domain model does not define how search works (full-text? ILIKE? pg_trgm?). PostgreSQL `ILIKE` on item name/description with no index is a full table scan on every keystroke search. For a menu with 200 items this is acceptable; for a future multi-restaurant scenario it is not.
- **Fix:** Add a note to api-design.md: "Search is implemented via PostgreSQL `ILIKE '%query%'` on `name` and `description`. A `pg_trgm` GIN index should be created for performance above ~500 items."

**PR-004: Analytics Endpoint Date Range Has No Timezone Handling**
- `GET /analytics/summary?from=&to=` takes date range parameters. A restaurant in IST (UTC+5:30) closing at midnight wants to query "today's" orders. If the API treats timestamps as UTC and the from/to parameters are dates without timezone, "today" in IST ≠ "today" in UTC. All analytics queries will produce wrong results for restaurants not in UTC.
- **Fix:** Require from/to to be ISO 8601 datetime strings with timezone offset, not bare dates. Store restaurant timezone in the `Restaurant` entity.

**PR-005: MVP Includes Analytics — This May Be Premature**
- Phase 1 MVP includes `GET /analytics/summary` and `GET /analytics/top-items`. For a demo portfolio project with one restaurant and weeks of data, these queries run against a tiny dataset and provide no real value to validate. But they add implementation complexity (date range filtering, aggregation queries) in the final milestone when the developer may be fatigued. The persona (Deepa, 41, manager) has "access order history and basic sales summaries" as a goal — but the roadmap makes clear she is testing the system with demo data. Analytics is a distraction from proving the core workflow.
- **Fix:** Defer analytics to Phase 2. Replace with a simple "today's orders" count shown on the manager dashboard (derivable from existing REST endpoints with no special analytics query).

---

## 10. Documentation Quality

---

**DQ-001: `cross-document-consistency-report.md` Documents Past Problems, Not Current State**
- The consistency report is a historical audit log of 20 issues and their resolutions. It is dated 2026-07-08 and states "resolutions applied." But a reader landing on this document cannot verify that the resolutions were actually applied to the referenced documents — they must cross-check every cited document manually. This creates a false sense of completeness. If any resolution was partially applied, the report gives no indication.
- **Fix:** Either delete the consistency report post-resolution (its purpose is served), or convert it into a living "known issues" tracker for new gaps found during implementation.

**DQ-002: No Sequence Diagrams for Critical Flows**
- The most complex interactions (concurrent guest join, atomic mark-paid, socket room auth at handshake) are described in prose and state machines. There are no sequence diagrams showing the interaction between Client → Nginx → API → DB → Socket.IO for these flows. A developer implementing these features must mentally reconstruct the sequence. The missing diagram types: (1) Guest join sequence (concurrent case), (2) `mark-paid` atomic transaction with rollback path, (3) Socket.IO handshake and room assignment.
- **Fix:** Add three Mermaid `sequenceDiagram` blocks to either the state-machines.md or a new `flows.md` document.

**DQ-003: `Restaurant` Entity Has No `timezone` Field**
- Identified in PR-004 above. All timestamp-based business operations (analytics, stale session detection at "8 hours," end-of-day concepts) require knowing the restaurant's local timezone. Without it, the system is implicitly UTC-only.

**DQ-004: No API Versioning Strategy**
- All endpoints are at `/auth/...`, `/orders/...`, etc. — no version prefix. Phase 2 adds payment endpoints and modifies the payment state machine. Phase 3 adds multi-tenancy. Without versioning, breaking changes in Phase 2/3 require all clients to update simultaneously. This is fine for MVP (one deployment, no external API consumers) but the ADRs do not acknowledge it as a conscious decision.
- **Fix:** Add an ADR or note: "No API versioning in MVP. All clients (React SPA) are deployed with the API. Breaking changes are coordinated deploys. API versioning (e.g. `/v1/`) will be introduced before any external API consumers exist."

**DQ-005: `must_change_password` Flow Is Incompletely Specified**
- BR-008.2 says "Default passwords must be changed on first login (enforced by `must_change_password` flag)." ADR-005 mentions the flag. But no document specifies: what happens if a staff member with `must_change_password = true` calls any endpoint other than `change-password`? Do all other endpoints return 403? 401? 422? The enforcement mechanism is not specified.
- **Fix:** Add to business rules: "A staff JWT issued when `must_change_password = true` has a restricted claim (e.g. `restricted: true`). All endpoints except `POST /auth/staff/change-password` return 403 with `{ detail: 'Password change required' }` for restricted tokens."

**DQ-006: Inconsistent Naming — `slug` vs `qr_token` vs `session_code`**
- The URL pattern is `/r/{restaurant-slug}/t/{qr_token}`. In API design, the menu domain uses `restaurant_slug` as a path parameter. In the Restaurant entity, the field is `slug`. In business rules and flow docs it appears as "restaurant-slug" (hyphenated in URL context) and "restaurant_slug" (underscore in code context). Minor, but code generation from the docs will produce inconsistent names.

**DQ-007: No ADR for TanStack Query**
- The roadmap lists TanStack Query (React Query) as a frontend state library. This is a non-trivial dependency decision (it shapes how all server state is fetched, cached, and invalidated in the React app). No ADR or rationale exists for this choice. The interaction between TanStack Query's cache and Socket.IO event-driven updates (when to `invalidateQueries` vs. `setQueryData`) is a significant implementation decision that is entirely undocumented.

---

## Implementation Readiness Score

**Score: 71 / 100**

### What Prevents 100%

| Gap | Points Deducted | Reason |
|---|---|---|
| CI-003: Concurrent first-join race — `SELECT FOR UPDATE` not specified | −6 | Race condition that will manifest in a real restaurant; must be explicit before coding |
| CI-006: `OrderStatusHistory.changed_by` nullable not specified in schema | −4 | Will cause a constraint violation on the first customer order placement |
| CI-007: `qr_mode` field missing from Restaurant entity and API | −4 | Core feature (QR mode switching) has no data model or API backing |
| AR-002: Modifier hard-delete without FK guard on OrderItemModifier | −4 | Data integrity failure; menu management will corrupt order history |
| CI-004: `/close` endpoint semantically undefined | −3 | State machine and API conflict; implementation will be wrong |
| CI-005: BILL ServiceRequest dual responsibility | −2 | Will produce confusing implementation coupling |
| SR-005: `Secure` flag missing from refresh cookie spec | −2 | Security gap; easy fix but must not be forgotten |
| SR-007: IDOR on guest order — session scope check missing | −2 | Security gap in a core endpoint |
| MBR-002: Force-close with PLACED orders — undefined behaviour | −2 | Kitchen will prepare orphaned orders |
| DQ-005: `must_change_password` enforcement mechanism unspecified | −1 | Implementation ambiguity on a security-critical flow |
| DM-002: `is_required` vs `min_selections` ambiguity in ModifierGroup | −1 | Validation logic will be inconsistent |
| **Total deducted** | **−31** | |

### What the Score Reflects

The core architecture is coherent and well-reasoned. The domain model is correct in its fundamentals. The state machines are nearly complete. The threat model is above average for a portfolio project. The documentation set is internally consistent on the major issues (the consistency report resolved 20 known conflicts).

The remaining 29 points are deducted for a cluster of **implementation-blocking gaps** (concurrent join locking, missing schema fields, undefined endpoint semantics, a hard-delete data integrity hole) and **security gaps** that are easy to miss but hard to retrofit (cookie `Secure` flag, IDOR scope check, CSP policy specification).

None of the gaps require architectural redesign. They are all resolvable with targeted additions to the existing documents. Resolve the Critical and High priority issues before writing the first line of production code.
