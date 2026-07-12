# Orderly — State Machines

---

## 1. TableSession State Machine

### States

| State | Customers May Join | Orders May Be Placed | Description |
|---|---|---|---|
| `OPEN` | ✓ (first join triggers → ACTIVE) | ✗ | Session created by staff. No customer has joined yet. |
| `ACTIVE` | ✓ | ✓ | At least one customer device has joined. Normal service state. |
| `BILL_REQUESTED` | ✗ | ✗ | Bill has been generated. Waiter is settling the table. |
| `CLOSED` | ✗ | ✗ | Session complete. Table is free for the next group. |
| `CANCELLED` | ✗ | ✗ | Session abandoned before any orders (e.g. table reshuffled). |

**JOINABLE states:** OPEN, ACTIVE  
**ORDERABLE states:** ACTIVE only

### Valid Transitions

```mermaid
stateDiagram-v2
    [*] --> OPEN : WAITER or MANAGER opens session
    OPEN --> ACTIVE : First GuestDevice joins (atomic)
    OPEN --> CANCELLED : WAITER or MANAGER cancels before any joins
    ACTIVE --> BILL_REQUESTED : Customer requests bill or WAITER/MANAGER initiates bill
    BILL_REQUESTED --> ACTIVE : WAITER or MANAGER reopens session (current Bill voided)
    BILL_REQUESTED --> CLOSED : WAITER or MANAGER confirms payment — atomic closure
    ACTIVE --> CLOSED : MANAGER only (force-close; exceptional, requires reason)
    CLOSED --> [*]
    CANCELLED --> [*]
```

### Transition Permissions

| Transition | Who Can Trigger | Notes |
|---|---|---|
| [*] → OPEN | WAITER, MANAGER | Explicit staff action |
| OPEN → ACTIVE | System (automatic) | Triggered atomically when first GuestDevice successfully joins |
| OPEN → CANCELLED | WAITER, MANAGER | Only valid if zero GuestDevices have joined |
| ACTIVE → BILL_REQUESTED | Customer (via ServiceRequest BILL), WAITER, MANAGER | Generates Bill as side effect |
| BILL_REQUESTED → ACTIVE | WAITER, MANAGER | Voids current Bill as side effect |
| BILL_REQUESTED → CLOSED | WAITER, MANAGER | Atomic: Payment→CAPTURED, Bill→PAID, Session→CLOSED |
| ACTIVE → CLOSED | MANAGER only | Force-close with mandatory reason; skips billing |

### Invalid Transitions
- Any terminal state (CLOSED, CANCELLED) → any other state
- OPEN → BILL_REQUESTED or CLOSED (must reach ACTIVE first)
- Customer cannot directly drive session state; they trigger ServiceRequests

### Side Effects

| Transition | Side Effect |
|---|---|
| OPEN → ACTIVE | Implementation **must** acquire `SELECT ... FOR UPDATE` on the `TableSession` row before reading state, to serialize concurrent first-joins. GuestDevice record created; guest JWT issued and returned. |
| ACTIVE → BILL_REQUESTED | Bill generated from all non-cancelled orders; Payment record created (CREATED state) — both in one transaction; Bill.state = GENERATED; waiter notified via real-time event |
| BILL_REQUESTED → ACTIVE | Current Bill.state = VOIDED; current Payment.state = VOIDED; real-time event to all session devices |
| BILL_REQUESTED → CLOSED | Payment.state = CAPTURED; Bill.state = PAID; Session.state = CLOSED; all PENDING/ACKNOWLEDGED BILL-type ServiceRequests for this session auto-RESOLVED — single DB transaction |
| ACTIVE → CLOSED (force) | All orders in PLACED, ACCEPTED, or PREPARING state are auto-CANCELLED (reason: "Session force-closed by manager") within the same transaction. Any GENERATED Bill is VOIDED, its Payment VOIDED. Mandatory reason recorded. |

### Database Constraint
Partial unique index: `UNIQUE (table_id) WHERE state IN ('OPEN', 'ACTIVE', 'BILL_REQUESTED')` prevents two concurrent non-terminal sessions on the same table.

---

## 2. Order State Machine

### States

| State | Description |
|---|---|
| `PLACED` | Customer submitted the order. Awaiting kitchen action. |
| `ACCEPTED` | Kitchen has acknowledged. Preparation not yet started. |
| `PREPARING` | Kitchen is actively preparing. |
| `READY` | All items prepared. Waiting for waiter to collect and serve. |
| `SERVED` | Waiter has delivered the order to the table. |
| `CANCELLED` | Order stopped before or during preparation. Operational reason. |
| `REJECTED` | Kitchen cannot fulfill the order. Fulfillment reason. |

**Note:** DRAFT state does not exist. An Order record is created only when the customer submits. The client-side cart is not persisted on the server.

### Valid Transitions

```mermaid
stateDiagram-v2
    [*] --> PLACED : Customer submits order
    PLACED --> ACCEPTED : Kitchen or Manager accepts
    PLACED --> REJECTED : Kitchen or Manager rejects (cannot fulfill)
    PLACED --> CANCELLED : Waiter or Manager cancels
    ACCEPTED --> PREPARING : Kitchen or Manager starts preparation
    ACCEPTED --> CANCELLED : Waiter or Manager cancels
    PREPARING --> READY : Kitchen or Manager marks ready
    PREPARING --> CANCELLED : Manager cancels (exceptional)
    READY --> SERVED : Waiter or Manager marks served
    SERVED --> [*]
    CANCELLED --> [*]
    REJECTED --> [*]
```

### Transition Permissions

| Transition | Who Can Trigger | Semantic |
|---|---|---|
| [*] → PLACED | Customer (GuestDevice) | Order submission |
| PLACED → ACCEPTED | KITCHEN, MANAGER | Kitchen can fulfill this order |
| PLACED → REJECTED | KITCHEN, MANAGER | Kitchen cannot fulfill (item out of stock, etc.) |
| PLACED → CANCELLED | WAITER, MANAGER | Operational cancellation |
| ACCEPTED → PREPARING | KITCHEN, MANAGER | Preparation started |
| ACCEPTED → CANCELLED | WAITER, MANAGER | Operational cancellation before prep |
| PREPARING → READY | KITCHEN, MANAGER | All items ready |
| PREPARING → CANCELLED | MANAGER only | Exceptional (customer left, emergency) |
| READY → SERVED | WAITER, MANAGER | Delivery to table confirmed |

**KITCHEN may REJECT and ACCEPT/PREPARING/READY transitions. KITCHEN may NOT CANCEL.**  
**WAITER may CANCEL (PLACED, ACCEPTED) and SERVE (READY). WAITER may NOT REJECT.**

### Invalid Transitions
- Any terminal state (SERVED, CANCELLED, REJECTED) → any state
- Regression (e.g. READY → ACCEPTED) is not permitted
- Customer cannot transition an order past PLACED

### Side Effects

| Transition | Side Effect |
|---|---|
| [*] → PLACED | Real-time event to KDS (kitchen room); waiter notified |
| PLACED → ACCEPTED | Real-time status update to customer session room |
| PLACED → REJECTED | Waiter notified via real-time event; customer sees rejection reason |
| ACCEPTED → PREPARING | Preparation timestamp recorded; elapsed time tracking starts |
| PREPARING → READY | Waiter notified via real-time event (items ready for Table X) |
| READY → SERVED | OrderStatusHistory entry written |
| Any → CANCELLED | OrderStatusHistory entry with actor and reason; order excluded from bill computation |
| Any → REJECTED | OrderStatusHistory entry; order excluded from bill computation |

### Idempotency
- Client generates one idempotency key per logical order submission and reuses it on retries.
- Server stores `idempotency_key` on the Order. Database unique constraint on `(session_id, idempotency_key)` is the definitive guard.
- If the same key arrives again, the existing order response is returned. No new record is created. No side effects are repeated.
- If the existing order is in a state beyond PLACED (e.g. ACCEPTED), the current state is returned without error.

---

## 3. Payment State Machine (MVP Scope)

MVP uses manual payment only. The full online payment state machine (PENDING, AUTHORIZED, webhook-driven) is a Phase 2 concern.

### MVP States

| State | Description |
|---|---|
| `CREATED` | Payment record created alongside the Bill. |
| `CAPTURED` | WAITER or MANAGER confirms manual payment received. |
| `VOIDED` | Payment voided when the associated Bill is voided (session reopen). |

### MVP Transitions

```mermaid
stateDiagram-v2
    [*] --> CREATED : Bill is generated
    CREATED --> CAPTURED : WAITER or MANAGER confirms payment (atomic with Bill→PAID and Session→CLOSED)
    CREATED --> VOIDED : Bill is voided (session reopen)
    CAPTURED --> [*]
    VOIDED --> [*]
```

### Phase 2 States (documented for schema planning)

These states are **not implemented in MVP** but the Payment entity is designed to accommodate them in Phase 2 migrations:

| State | Description |
|---|---|
| `PENDING` | Payment initiated with provider. Awaiting customer action. |
| `AUTHORIZED` | Card authorized but not captured. |
| `FAILED` | Provider reported failure. |
| `REFUNDED` | Full refund processed. |

### MVP Rules
- CAPTURED is triggered only by `POST /bills/{id}/mark-paid`, not by any client-side assertion.
- CAPTURED transitions are atomic with Bill→PAID and Session→CLOSED in one database transaction.
- A voided Payment (from session reopen) results in a new Payment record being created when the next Bill is generated.

---

## 4. ServiceRequest State Machine

### States

| State | Description |
|---|---|
| `PENDING` | Request raised; no staff has seen it. |
| `ACKNOWLEDGED` | A WAITER or MANAGER has acknowledged it. |
| `RESOLVED` | The request has been fulfilled. |

### Valid Transitions

```mermaid
stateDiagram-v2
    [*] --> PENDING : Customer (GuestDevice) raises request
    PENDING --> ACKNOWLEDGED : WAITER or MANAGER acknowledges
    ACKNOWLEDGED --> RESOLVED : WAITER or MANAGER resolves
    PENDING --> RESOLVED : WAITER or MANAGER resolves directly
    RESOLVED --> [*]
```

### Transition Permissions

| Transition | Who Can Trigger |
|---|---|
| [*] → PENDING | Customer (GuestDevice) — requires ACTIVE session |
| PENDING → ACKNOWLEDGED | WAITER, MANAGER |
| ACKNOWLEDGED → RESOLVED | WAITER, MANAGER |
| PENDING → RESOLVED | WAITER, MANAGER |

---

## 5. Bill State Machine

### States

| State | Description |
|---|---|
| `GENERATED` | Bill computed from session orders. Current non-VOIDED bill. |
| `PAID` | Payment confirmed by WAITER or MANAGER (manual MVP). |
| `VOIDED` | Bill voided because the session was reopened. A new Bill will be generated when the bill is requested again. |

### Valid Transitions

```mermaid
stateDiagram-v2
    [*] --> GENERATED : Bill requested and computed
    GENERATED --> PAID : POST /bills/{id}/mark-paid (atomic with Payment→CAPTURED and Session→CLOSED)
    GENERATED --> VOIDED : WAITER or MANAGER reopens session (POST /table-sessions/{id}/reopen)
    PAID --> [*]
    VOIDED --> [*]
```

### Rules
- At most one non-VOIDED Bill per session at any time (partial unique index: `UNIQUE (session_id) WHERE state != 'VOIDED'`).
- A session may have multiple VOIDED Bills from previous reopen cycles, plus one current GENERATED or PAID Bill.
- VOIDED bills are retained for audit. They are never deleted.
- PAID is a terminal state. Corrections to a paid bill are handled manually by the MANAGER outside the system in MVP.
- Bill amounts are immutable once in GENERATED state. The bill reflects orders and rates at the moment of generation.
- A Bill in VOIDED state does not close the session. The session returned to ACTIVE when the bill was voided.
- The atomic `POST /bills/{id}/mark-paid` side effects are: Payment → CAPTURED, Bill → PAID, TableSession → CLOSED, all PENDING/ACKNOWLEDGED BILL-type ServiceRequests for the session → RESOLVED. If any step fails, the entire transaction rolls back.
- A Payment record is created atomically when the Bill is generated (ACTIVE → BILL_REQUESTED transition). A Bill without an associated Payment record is an invalid state.

### GuestDevice Behavior After Session State Changes

| State | Menu browsing | New joins | Place order | View bill | Track order |
|---|---|---|---|---|---|
| OPEN | ✓ (no JWT needed for menu) | ✓ (first join triggers ACTIVE) | ✗ | ✗ | ✗ |
| ACTIVE | ✓ | ✓ | ✓ | ✓ (if bill exists) | ✓ |
| BILL_REQUESTED | ✓ | ✗ | ✗ | ✓ | ✓ |
| CLOSED | ✓ (menu is public) | ✗ | ✗ | ✓ (historical) | ✓ (historical) |
| CANCELLED | ✓ (menu is public) | ✗ | ✗ | ✗ | ✗ |
