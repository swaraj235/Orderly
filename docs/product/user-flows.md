# Orderly — User Flows

---

## Flow 1: Complete Customer Journey (End-to-End)

```
Customer arrives and sits at Table 7
         │
         ▼
Scans QR code on the table
(QR encodes: /r/{restaurant-slug}/t/{qr_token})
         │
         ▼
Browser opens Orderly Customer UI
Menu is displayed immediately — no auth needed for browsing
         │
         ▼
System: POST /auth/guest/join { qr_token }

QR_ONLY mode (MVP default):
- Backend looks up RestaurantTable by qr_token
- Checks for JOINABLE session (OPEN or ACTIVE)
- If none → "Please ask your waiter to open your session"
- If found → issues GuestDevice record + guest JWT

QR_PLUS_SESSION_CODE mode (production recommended):
- Customer additionally enters the short code from the table card or waiter
- Backend verifies code against session_join_secret_hash
- On match → issues GuestDevice record + guest JWT
- On mismatch or 3 failed attempts → rate-limited response
         │
         ▼
First device to join: session transitions OPEN → ACTIVE (atomic DB transaction)
Additional devices: join ACTIVE session directly
         │
         ▼
Customer lands on Menu page
(Table label shown: "Table 7 • The Plaza")
         │
         ▼
Customer browses menu
- Views categories, filters (veg/non-veg/vegan/gluten-free), searches items
- Opens item detail (image, description, price, modifiers)
- Prices shown are current menu prices — these are ESTIMATES for display
         │
         ▼
Customer selects item
- Chooses quantity
- Selects modifier options (required groups must be completed)
- Adds item note (optional, e.g. "no onions")
- Taps "Add to Cart"
(Cart is client-side localStorage only — not synced to server)
         │
         ▼
Customer reviews cart
- Cart subtotal shown = sum of item prices × quantities + modifier extras
- Tax/service charge estimate may be shown (marked ESTIMATE, not final)
- Final tax and service charge are calculated at bill generation, not here
         │
         ▼
Customer places order
POST /orders { idempotency_key (client-generated UUID), session_id, items[] }
         │
         ▼
Server validates:
- Session is ACTIVE
- All items are available
- Required modifiers are selected
- Idempotency key not already used
- GuestDevice is valid and not revoked
Prices snapshotted from DB at this moment (server price is authoritative)
         │
         ▼
Order confirmation shown
- Order ID, state: PLACED
- Estimated wait message
         │
         ▼
Real-time order tracking (Socket.IO session room)
- Customer device listens to their session room
- Server pushes state updates: PLACED → ACCEPTED → PREPARING → READY → SERVED
         │
         ▼
Customer may place additional order rounds mid-meal
(Each new order is a separate POST /orders within the same session)
         │
         ▼
Customer requests the bill
POST /service-requests { type: "BILL" }
         │
         ▼
Server:
- Generates Bill from all non-cancelled orders in the session
- Transitions session: ACTIVE → BILL_REQUESTED
- Notifies waiter via real-time event
         │
         ▼
Bill summary shown to customer
- Itemized list of all orders
- Subtotal (from OrderItem snapshots), tax (snapshotted rate), service charge, total
- This is the FINAL, authoritative bill — not an estimate
         │
         ▼
[MVP] Customer waits for waiter to collect payment
[Phase 2] Customer pays digitally via Orderly
         │
         ▼
Waiter marks bill paid → Session closes
Customer's guest JWT remains valid but all operations on the session are blocked
```

---

## Flow 2: Order Lifecycle — Kitchen Perspective

```
New order arrives (placed by customer)
         │
         ▼
Socket.IO push to kitchen room: new order event
KDS shows new order card
(Table number, elapsed time, items, modifiers, special instructions, notes)
         │
         ▼
Kitchen taps ACCEPT
POST /orders/{id}/accept
State: PLACED → ACCEPTED
Customer receives real-time update
         │
         ▼
Kitchen taps PREPARING
POST /orders/{id}/start-preparing
State: ACCEPTED → PREPARING
Preparation timer starts
         │
         ▼
Dish completed
POST /orders/{id}/mark-ready
State: PREPARING → READY
Waiter receives real-time notification: items ready for Table 7
         │
         ▼
Waiter delivers order and marks served
POST /orders/{id}/mark-served
State: READY → SERVED
```

---

## Flow 3: Waiter Service Flow

```
Waiter opens Waiter Dashboard (authenticated with staff JWT)
         │
         ▼
Waiter dashboard connects to Socket.IO restaurant room
         │
         ▼
Tables overview: table number, session state, pending alerts
         │
         ▼
Notification: "Table 7 — New Order Placed"
         │
         ▼
Waiter inspects Table 7 → sees full order detail, kitchen status per order
         │
         ▼
Notification: "Table 7 — Items READY"
         │
         ▼
Waiter delivers items
POST /orders/{id}/mark-served
         │
         ▼
Notification: "Table 7 — Bill Requested"
         │
         ▼
Waiter reviews bill (itemized, correct totals confirmed)
Waiter presents bill to customer
         │
         ▼
Customer pays (cash or external card)
         │
         ▼
Waiter: POST /bills/{id}/mark-paid
Server atomic transaction:
  1. Payment.state → CAPTURED
  2. Bill.state → PAID
  3. TableSession.state → CLOSED
All three or none (transaction rollback on failure)
         │
         ▼
Table 7 is now CLOSED and available for a new session
```

---

## Flow 4: Session Reopen (Bill Requested → New Items Added)

```
Session is in BILL_REQUESTED
Current Bill is GENERATED
         │
         ▼
Customer asks waiter to add more items
         │
         ▼
Waiter: POST /table-sessions/{id}/reopen
Server:
  - Current Bill.state → VOIDED
  - Current Payment.state → VOIDED (if CREATED)
  - Session.state → ACTIVE
  - Real-time event sent to session devices
         │
         ▼
Customer can now place new orders
(Additional devices may also join again)
         │
         ▼
Customer requests bill again (POST /service-requests { type: "BILL" })
Server:
  - New Bill v2 GENERATED (includes all non-cancelled orders including the new ones)
  - Session → BILL_REQUESTED
```

---

## Flow 5: Admin — Menu Update Flow

```
Manager logs into Admin Dashboard
         │
         ▼
Navigates to Menu → Categories
         │
         ▼
Creates or edits a MenuCategory (e.g. "Starters")
         │
         ▼
Creates or edits a MenuItem
- Name, description, price (base_price), image
- Category assignment
- Dietary tags
- Modifier groups and options
- Available flag
         │
         ▼
Saves item → immediately visible on customer menu
         │
         ▼
If item toggled unavailable:
- Shown as "Unavailable" on customer menu (cannot be carted)
- Existing orders with that item: NOT affected (prices snapshotted at placement time)
- If item has a required modifier group with all options unavailable,
  the item effectively cannot be ordered and the UI shows it as unavailable
```

---

## Flow 6: Table Session Lifecycle

```
Manager/Waiter opens session
POST /table-sessions { table_id }
TableSession.state = OPEN
         │
         ▼
First customer scans QR → joins session
POST /auth/guest/join { qr_token [, session_code] }
Atomic DB transaction:
  - GuestDevice record created
  - TableSession.state: OPEN → ACTIVE
  - Guest JWT issued
         │
         ▼
Additional customers scan QR → join ACTIVE session
(No state transition — session stays ACTIVE)
         │
         ▼
Orders placed, served → session remains ACTIVE
         │
         ▼
Customer requests bill
POST /service-requests { type: "BILL" }
Session.state: ACTIVE → BILL_REQUESTED
Bill v1 GENERATED
         │
         ▼
[Optional] Waiter reopens session
POST /table-sessions/{id}/reopen
Bill v1 VOIDED, Session.state: BILL_REQUESTED → ACTIVE

[Or] Waiter confirms payment
POST /bills/{id}/mark-paid (atomic)
Session.state: BILL_REQUESTED → CLOSED
Table available for new session
```
