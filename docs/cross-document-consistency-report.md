# Orderly — Cross-Document Consistency Report

**Date:** 2026-07-08  
**Scope:** Full documentation set review prior to implementation

---

## Issue Inventory

| # | Issue | Affected Documents | Resolution |
|---|---|---|---|
| 1 | OPEN state allows joins but this isn't explicitly documented | state-machines.md, business-rules.md, api-design.md, user-flows.md | Define JOINABLE = {OPEN, ACTIVE}, ORDERABLE = {ACTIVE} with explicit per-state join/order behavior |
| 2 | QR permanent token is insufficient authorization for joining a session | threat-model.md, domain-model.md, api-design.md, business-rules.md, ADR-005 | Add session_join_secret to TableSession; define two modes; default to QR_ONLY for MVP with documented residual risk; separate ADR-006 |
| 3 | GuestDevice.device_token stores a raw token in the DB; JWT claims are unspecified | domain-model.md, api-design.md, ADR-005 | Remove device_token field; specify JWT claims; define server-side revocation check chain |
| 4 | Staff refresh token is described as fully stateless but is actually DB-backed | ADR-005, roadmap.md (stack summary) | Add StaffRefreshSession entity to domain model; correct stateless claim; define rotation and revocation |
| 5 | Order cancellation permissions are contradictory: BR-004.2 allows KITCHEN to CANCEL, but state-machines.md only allows WAITER/MANAGER to CANCEL | business-rules.md, state-machines.md, api-design.md | REJECT = kitchen/manager for fulfillment failures; CANCEL = waiter/manager for operational reasons; KITCHEN cannot CANCEL |
| 6 | BR-004.5 promises item-level cancellation but no OrderItem state exists | business-rules.md, domain-model.md | Remove item-level cancellation from MVP scope; only whole-order cancel/reject; document as future feature |
| 7 | Bill cardinality is ||--|| (one per session) but reopen/void/regenerate lifecycle requires multiple bills per session | domain-model.md, state-machines.md, business-rules.md, api-design.md, risks-and-edge-cases.md | Change to one-to-many (session has multiple Bills, one current non-VOIDED); update constraints, ERD, and API |
| 8 | mark-paid is described as a single waiter action but the side effects (Bill→PAID, Session→CLOSED) are not defined as one atomic transaction | api-design.md, state-machines.md, user-flows.md, business-rules.md | Define POST /bills/{id}/mark-paid as an atomic transaction that captures payment, closes bill, and closes session |
| 9 | Role model uses MANAGER and ADMIN inconsistently; personas.md uses Manager/Admin, StaffUser has both, but permissions are only listed as MANAGER | domain-model.md, business-rules.md, api-design.md, personas.md, threat-model.md | Remove ADMIN role from MVP. MANAGER is the highest staff role in the restaurant. Super-admin (platform operator) is out of scope for MVP |
| 10 | Socket.IO room authorization is unspecified; client is trusted to self-assign rooms | api-design.md, container-design.md | Add explicit Socket.IO authorization section; server derives rooms from JWT at handshake; never trust client room names |
| 11 | Customer persona mentions split billing as a goal despite MVP explicitly excluding it | personas.md | Rewrite customer goals to focus on fast ordering, live status, shared itemized bill, reduced waiting |
| 12 | Cart shows taxes/service charges as UI display but final rates are snapshotted at bill generation; relationship not clarified | user-flows.md, business-rules.md | Clarify: cart totals are estimates; OrderItem prices are snapshotted at placement; tax/SC rates are snapshotted at bill generation |
| 13 | Idempotency key described as having a TTL on the database constraint, which is incorrect | risks-and-edge-cases.md, threat-model.md, state-machines.md | Database unique constraint has no TTL. Application may implement cleanup of very old records separately. Fix language |
| 14 | Partial unique index for one active session per table doesn't cover OPEN state | domain-model.md, risks-and-edge-cases.md | Fix: partial index covers WHERE state IN ('OPEN','ACTIVE','BILL_REQUESTED'); atomic OPEN→ACTIVE on first join defined |
| 15 | CI is placed in Milestone 1.9 (Week 12); testing is also Week 12; these should run alongside each feature milestone | roadmap.md | Move CI to Milestone 1.1; add tests to each domain milestone; Week 12 = E2E, security review, hardening, demo data |
| 16 | ADR-001 claims NestJS "hides" architecture and Express is "more representative of production systems" — both overstated | ADR-001, container-design.md | Rewrite: NestJS provides an opinionated architecture; Express requires defining your own; choose Express for transparency of architectural decisions during learning |
| 17 | PaymentAttempt is a Phase 2 concern (provider webhooks, retries) but is modeled as a Phase 1 entity | domain-model.md, state-machines.md, roadmap.md | Defer PaymentAttempt to Phase 2; MVP Payment entity is simplified: provider=MANUAL, states=CREATED→CAPTURED only |
| 18 | BILL_REQUESTED state blocks new GuestDevice joins but this isn't stated in session join semantics | business-rules.md, api-design.md, state-machines.md | Explicitly document BILL_REQUESTED blocks joins and orders |
| 19 | SSE connection limit rationale is inaccurate (limits are per-browser-origin-context, not shared across all restaurant devices) | container-design.md | Correct rationale; keep Socket.IO decision but justify on room semantics, reconnection, and transport fallback |
| 20 | TableSession constraint says "ACTIVE or BILL_REQUESTED" but misses OPEN state from the uniqueness constraint | domain-model.md | Fix: at most one session in {OPEN, ACTIVE, BILL_REQUESTED} per table at any time |

---

## Resolutions Applied

### Issue 1 — Session Join Semantics
**Resolution:** business-rules.md, state-machines.md, api-design.md, user-flows.md updated to define:
- JOINABLE = OPEN, ACTIVE
- ORDERABLE = ACTIVE only
- BILL_REQUESTED, CLOSED, CANCELLED all block joins and orders

### Issue 2 — QR + Session Security
**Resolution:** Created standalone ADR-006. Domain model updated: TableSession gains `session_join_secret_hash` field. Two modes documented: QR_ONLY (default MVP) and QR_PLUS_SESSION_CODE (recommended production). Threat model TH-001 updated. api-design /auth/guest/join updated to reflect credential check.

### Issue 3 — GuestDevice Token Model
**Resolution:** domain-model.md: removed `device_token` field; added `revoked_at`. JWT claims specified. Server-side check chain documented: valid JWT → GuestDevice not revoked → GuestDevice in claimed session → Session in appropriate state.

### Issue 4 — Staff Refresh Token
**Resolution:** domain-model.md: added StaffRefreshSession entity. ADR-005 corrected. roadmap.md auth description corrected from "stateless" to "JWT-based with database-backed refresh sessions."

### Issue 5 — Cancellation Permissions
**Resolution:** Unified across business-rules.md, state-machines.md, api-design.md:
- REJECT = KITCHEN | MANAGER (fulfillment reason)
- CANCEL = WAITER | MANAGER (operational reason)
- KITCHEN may not CANCEL

### Issue 6 — Item-Level Cancellation
**Resolution:** BR-004.5 removed from business-rules.md. Item-level cancellation documented as Phase 3 feature.

### Issue 7 — Bill Cardinality
**Resolution:** domain-model.md ERD changed to TableSession ||--o{ Bill. Constraint: at most one non-VOIDED Bill per session (partial unique index). Business rules, state machine, API, and edge cases updated to reflect void-and-regenerate lifecycle.

### Issue 8 — Payment/Closure Atomicity
**Resolution:** api-design.md documents POST /bills/{id}/mark-paid as atomic: Payment→CAPTURED, Bill→PAID, Session→CLOSED in one DB transaction. State machines updated with side effects. Inconsistent states (Bill PAID + Session BILL_REQUESTED) are impossible by design.

### Issue 9 — Role Model
**Resolution:** ADMIN role removed. MVP roles: WAITER | KITCHEN | MANAGER. MANAGER is the highest restaurant-level role. Permission matrix added to domain-model.md. All API auth tables, persona doc, business rules updated.

### Issue 10 — Socket.IO Authorization
**Resolution:** New section added to container-design.md. Server derives authorized rooms from JWT at socket handshake. Client never specifies rooms. Behavior on expiry and reconnect defined.

### Issue 11 — Customer Persona
**Resolution:** personas.md Customer goals rewritten to emphasize fast ordering, live status, shared itemized bill, reduced waiting. Split billing moved to "not a goal for MVP."

### Issue 12 — Cart vs. Bill Estimate Semantics
**Resolution:** business-rules.md BR-005 clarified. user-flows.md cart step annotated. Three-level pricing model documented: (1) menu base_price = browsing display; (2) OrderItem snapshot = order confirmation truth; (3) bill total = final financial truth with tax/SC snapshots.

### Issue 13 — Idempotency Key TTL
**Resolution:** risks-and-edge-cases.md corrected: database unique constraint has no TTL. If application-level record cleanup is desired, it is a separate background maintenance task. Constraint alone is indefinite.

### Issue 14 — Partial Unique Index for Sessions
**Resolution:** domain-model.md constraint corrected to WHERE state IN ('OPEN','ACTIVE','BILL_REQUESTED').

### Issue 15 — Roadmap Sequencing
**Resolution:** roadmap.md revised: CI in 1.1, tests alongside each milestone, Week 12 for E2E/hardening. Secure session join in 1.3. Socket.IO auth in 1.6.

### Issue 16 — ADR Inaccuracies
**Resolution:** ADR-001 and container-design.md rewritten with accurate, neutral language.

### Issue 17 — PaymentAttempt Deferral
**Resolution:** domain-model.md: PaymentAttempt deferred to Phase 2. MVP Payment entity simplified. State machine simplified for MVP. roadmap.md updated.

### Issues 18–20
**Resolution:** Applied inline in the relevant documents as part of the above changes.
