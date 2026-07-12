# Orderly — Roadmap

---

## Phase 1 — MVP: Full Ordering Workflow (Months 1–3)

**Goal:** A working, deployed system demonstrating the complete restaurant workflow end-to-end for one restaurant.

---

### Milestone 1.1 — Foundation (Week 1)

Sets up the repository, tooling, and development environment. CI runs on every push from this point forward.

- [ ] Repository scaffolding: monorepo structure (`apps/api`, `apps/web`, `docs/`, `infra/`)
- [ ] Backend: Node.js + Express + TypeScript project setup
- [ ] Frontend: Vite + React + TypeScript project setup
- [ ] Docker Compose for local development (API + PostgreSQL)
- [ ] Environment variable management (`.env.example`, `dotenv`)
- [ ] Basic health check endpoint (`GET /health`, `GET /health/ready`)
- [ ] Structured logging (Pino, JSON format)
- [ ] ESLint + Prettier configuration for both apps
- [ ] Git branch strategy documented (`main`, `develop`, feature branches)
- [ ] **GitHub Actions CI pipeline** (lint, TypeScript type-check) — CI is established here, not in Week 12
- [ ] `.gitignore` with `.env` files, `node_modules`, `dist`

---

### Milestone 1.2 — Database Schema (Week 2)

Establishes the authoritative data model in Drizzle schema files and generates initial migrations.

- [ ] Drizzle ORM setup and `drizzle-kit` configuration
- [ ] Core schema: `Restaurant`, `RestaurantTable`, `StaffUser`, `StaffRefreshSession`
- [ ] Session schema: `TableSession`, `GuestDevice`
- [ ] Menu schema: `MenuCategory`, `MenuItem`, `ModifierGroup`, `ModifierOption`
- [ ] Order schema: `Order`, `OrderItem`, `OrderItemModifier`, `OrderStatusHistory`
- [ ] Service and billing schema: `ServiceRequest`, `Bill`, `Payment`
- [ ] All partial unique indexes (session state constraint, bill state constraint, idempotency key constraint)
- [ ] Initial migration applied and verified
- [ ] CI: migration lint check added (verify migrations are up-to-date with schema)

---

### Milestone 1.3 — Authentication and Table Management (Week 3)

- [ ] Staff login endpoint (`POST /auth/staff/login`) with bcrypt validation
- [ ] JWT access token issuance (15-minute expiry)
- [ ] Database-backed refresh session creation
- [ ] Refresh token rotation (`POST /auth/staff/refresh`)
- [ ] Logout and refresh session revocation (`POST /auth/staff/logout`)
- [ ] `must_change_password` enforcement (`POST /auth/staff/change-password`)
- [ ] Auth middleware and RBAC middleware (roles: WAITER, KITCHEN, MANAGER)
- [ ] Rate limiting on login endpoint (5 failed attempts per 15 min per IP)
- [ ] Table CRUD (`GET`, `POST`, `PUT /tables`, `POST /tables/{id}/rotate-qr`)
- [ ] QR token generation (32-byte random, base64url)
- [ ] QR code image generation (`GET /tables/{id}/qr`)
- [ ] Restaurant settings read/update (`GET /PUT /admin/restaurant`)
- [ ] **Secure session join** (`POST /auth/guest/join`) supporting both QR_ONLY and QR_PLUS_SESSION_CODE modes
- [ ] `session_join_secret_hash` generation on session open (QR_PLUS_SESSION_CODE mode)
- [ ] Session open/cancel/close endpoints with state machine enforcement
- [ ] Atomic OPEN → ACTIVE transition on first GuestDevice join
- [ ] GuestDevice revocation endpoint
- [ ] CI: integration tests for auth flow, session state machine, join credential validation

---

### Milestone 1.4 — Menu Management (Week 4–5)

- [ ] MenuCategory CRUD (with `sort_order`, `is_visible`)
- [ ] MenuItem CRUD (with `base_price`, `is_available`, dietary tags, `sort_order`)
- [ ] ModifierGroup and ModifierOption management
- [ ] Item availability toggle (MANAGER and KITCHEN roles)
- [ ] Customer-facing menu API: `GET /menu/{slug}`, items, categories (no auth)
- [ ] Admin dashboard: Menu management UI (category list, item list, modifier editor)
- [ ] CI: unit tests for menu availability business rules

---

### Milestone 1.5 — Customer Ordering Flow (Week 6–7)

- [ ] Customer UI: QR scan → join flow (both modes)
- [ ] Holding screen: "Session not ready" (EC-001)
- [ ] Session unavailable screen: "Bill requested" (EC-002)
- [ ] Menu browsing UI: category tabs, dietary filters, search
- [ ] Item detail modal: modifiers, notes, quantity selector
- [ ] Client-side cart (localStorage persistence, restoration on load)
- [ ] Cart estimate vs. bill final semantics documented in UI
- [ ] Order placement: `POST /orders` with idempotency key
- [ ] Server-side snapshot pricing validation
- [ ] Order confirmation screen with real-time state tracking (Socket.IO session room)
- [ ] Order placement error handling: unavailable items, session not ACTIVE
- [ ] CI: integration tests for order placement, idempotency key deduplication, state validation

---

### Milestone 1.6 — Kitchen Display System (Week 8)

- [ ] KDS UI: incoming orders queue, sorted by elapsed time
- [ ] Order state transitions from KDS: PLACED → ACCEPTED → PREPARING → READY
- [ ] REJECT from KDS (PLACED → REJECTED, kitchen cannot fulfill)
- [ ] Real-time order push via Socket.IO (kitchen room, server-assigned)
- [ ] Socket.IO server authorization at handshake (room assignment from JWT)
- [ ] Elapsed preparation time display
- [ ] Item unavailability toggle from KDS
- [ ] Re-fetch on reconnect pattern (`socket.on('connect', refetch)`)
- [ ] CI: integration tests for kitchen order transitions, REJECT permission (KITCHEN may not CANCEL)

---

### Milestone 1.7 — Waiter Dashboard (Week 9)

- [ ] Table overview: all tables with session state and alert badges
- [ ] Service request notifications (ASSISTANCE and BILL types)
- [ ] Order ready notifications (items-ready alert for Table X)
- [ ] Mark order served (`POST /orders/{id}/mark-served`)
- [ ] Cancel order (WAITER: PLACED and ACCEPTED; MANAGER: also PREPARING)
- [ ] Session reopen flow (`POST /table-sessions/{id}/reopen` → Bill voided)
- [ ] Active GuestDevice list per session
- [ ] GuestDevice revocation from waiter dashboard
- [ ] CI: integration tests for waiter permissions, cancellation state rules

---

### Milestone 1.8 — Billing (Week 10)

- [ ] Bill generation from session orders (excluding CANCELLED and REJECTED)
- [ ] Tax rate and service charge snapshots
- [ ] Customer bill view (itemized, session-scoped guest token access)
- [ ] Atomic `POST /bills/{id}/mark-paid` (Payment→CAPTURED, Bill→PAID, Session→CLOSED in one DB transaction)
- [ ] Bill void on session reopen (new Bill on re-request)
- [ ] Partial unique index enforcement tested (no two non-VOIDED bills per session)
- [ ] Bill summary on waiter dashboard
- [ ] CI: unit tests for bill computation, tax snapshot, atomic mark-paid transaction test

---

### Milestone 1.9 — Staff Account Management (Week 11)

- [ ] MANAGER creates WAITER and KITCHEN staff accounts
- [ ] MANAGER updates staff details and role
- [ ] MANAGER deactivates staff account (revokes all refresh sessions)
- [ ] MANAGER resets staff password (temporary password + must_change_password)
- [ ] Admin dashboard: Staff management UI
- [ ] CI: integration tests for staff CRUD, deactivation with refresh session revocation

---

### Milestone 1.10 — DevOps, Deployment, and Hardening (Week 12)

- [ ] Production Docker Compose (`docker-compose.prod.yml`)
- [ ] Nginx configuration (TLS termination, static SPA serving, API reverse proxy, WebSocket upgrade)
- [ ] Cloud deployment (DigitalOcean Droplet or Hetzner VPS)
- [ ] Let's Encrypt TLS via Certbot
- [ ] Database backup script (`pg_dump` cron job to object storage)
- [ ] Secret scanning in CI (GitHub built-in)
- [ ] E2E test: Customer QR scan → order → bill journey (Playwright)
- [ ] E2E test: Kitchen order acceptance flow
- [ ] Authorization tests: cross-role access attempts, IDOR attempts
- [ ] Load test: concurrent order placement (k6 or autocannon)
- [ ] Demo data seed script (one restaurant, 8 tables, full menu)
- [ ] README deployment guide
- [ ] Rate limiting validation test

---

## Phase 2 — Payments and Polish (Month 4–5)

**Goal:** Real payment gateway, improved UX, operational observability.

- [ ] Razorpay or Stripe integration (payment order creation)
- [ ] Webhook endpoint with HMAC signature validation
- [ ] Full payment state machine (CREATED, PENDING, AUTHORIZED, CAPTURED, FAILED, REFUNDED)
- [ ] PaymentAttempt entity for retry audit trail
- [ ] Customer payment UI flow (redirect or embedded)
- [ ] Refund workflow (basic)
- [ ] Email: staff password reset (Phase 2 email service)
- [ ] Improved analytics: revenue summary, order velocity, top items
- [ ] Waiter override: session reopen after bill requested
- [ ] Configurable auto-close for stale sessions
- [ ] Structured request correlation ID propagation
- [ ] Basic metrics (Prometheus-compatible endpoint, or log-based dashboards)
- [ ] Performance profiling: slow query log review

---

## Phase 3 — Scale and Features (Month 6+)

**Goal:** Advanced features and production-grade concerns.

**Features (ordered by value):**
- [ ] Multiple restaurants (multi-tenancy via ADMIN role and restaurant management API)
- [ ] Multiple branches per restaurant
- [ ] Bill splitting (by item, by equal share)
- [ ] Individual diner tracking (per-device billing with GuestDevice display names)
- [ ] Item-level cancellation (OrderItem state machine)
- [ ] Advanced modifier groups (multi-select, nested options)
- [ ] Multilingual menu support
- [ ] PWA: push notifications for order status
- [ ] POS integration hooks
- [ ] Reservation system (basic)
- [ ] Loyalty and discounts (basic)

**Engineering exploration:**
- [ ] Redis adapter for Socket.IO horizontal scaling
- [ ] Kubernetes exploration (separate branch, not production)
- [ ] Event sourcing experiment for order history
- [ ] CDN for static assets and menu images

---

## Technology Stack Summary

| Layer | Technology | Rationale |
|---|---|---|
| Frontend | React + TypeScript + Vite | Industry standard, excellent DX, fast HMR |
| Styling | Vanilla CSS + CSS Modules | Full control, no framework lock-in |
| Frontend state | TanStack Query (React Query) | Server state caching, background refetch, stale-while-revalidate |
| Backend | Node.js + Express + TypeScript | Transparent architecture, low ceremony, well-understood |
| ORM | Drizzle ORM | Type-safe, SQL-visible query builder, plain SQL migrations |
| Database | PostgreSQL 16 | Strongly relational domain, partial indexes, transactions |
| Real-time | Socket.IO | Rooms, reconnection, transport fallback, in-process emission |
| Auth | JWT (access 15min + refresh 7d) + bcrypt + DB-backed refresh sessions | Revocable, industry standard |
| Validation | Zod | TypeScript-first, composable, shared between client and server |
| Logging | Pino | Structured JSON logs, fast, request correlation |
| Testing | Vitest (unit) + Supertest (integration) + Playwright (E2E) | Best-in-class per level |
| Containerization | Docker + Docker Compose | Standard, educational, production-ready |
| CI | GitHub Actions | Native GitHub integration, free for public repos |
| Deployment | Single VPS (DigitalOcean / Hetzner) | Simple, cost-effective, educational |
| Reverse Proxy | Nginx | TLS termination, static serving, WebSocket proxy |
| QR Generation | `qrcode` npm package | Simple, well-maintained, no external service |

---

## Repository Structure

```
orderly/
├── apps/
│   ├── api/                          # Backend Express application
│   │   ├── src/
│   │   │   ├── modules/
│   │   │   │   ├── auth/             # Staff + guest auth, refresh session
│   │   │   │   ├── restaurants/
│   │   │   │   ├── tables/
│   │   │   │   ├── sessions/         # TableSession, GuestDevice
│   │   │   │   ├── menu/
│   │   │   │   ├── orders/
│   │   │   │   ├── kitchen/
│   │   │   │   ├── service-requests/
│   │   │   │   ├── bills/
│   │   │   │   ├── payments/
│   │   │   │   └── analytics/
│   │   │   ├── middleware/
│   │   │   │   ├── auth.middleware.ts          # JWT validation
│   │   │   │   ├── rbac.middleware.ts          # Role enforcement
│   │   │   │   ├── validate.middleware.ts      # Zod body validation
│   │   │   │   ├── error.middleware.ts         # RFC 7807 error responses
│   │   │   │   └── rateLimiter.middleware.ts
│   │   │   ├── lib/
│   │   │   │   ├── db.ts             # Drizzle client
│   │   │   │   ├── logger.ts         # Pino logger
│   │   │   │   ├── realtime.ts       # Socket.IO server (room auth)
│   │   │   │   └── errors.ts         # AppError classes
│   │   │   └── app.ts
│   │   ├── drizzle/
│   │   │   ├── schema/               # Drizzle schema files (one per domain)
│   │   │   └── migrations/           # Generated SQL migration files
│   │   ├── Dockerfile
│   │   └── package.json
│   │
│   └── web/                          # Frontend React application
│       ├── src/
│       │   ├── customer/             # Customer ordering UI
│       │   ├── waiter/               # Waiter dashboard
│       │   ├── kitchen/              # KDS
│       │   ├── admin/                # Manager dashboard
│       │   ├── shared/
│       │   │   ├── components/       # Shared UI components
│       │   │   ├── hooks/            # Shared hooks (useSocket, useAuth)
│       │   │   ├── api/              # API client (fetch wrappers, typed)
│       │   │   └── types/            # Shared TypeScript types (mirrored from API)
│       │   ├── router.tsx            # React Router config with lazy loading
│       │   └── main.tsx
│       ├── Dockerfile
│       └── package.json
│
├── docs/
│   ├── product/
│   │   ├── vision.md
│   │   ├── personas.md
│   │   ├── user-flows.md
│   │   └── business-rules.md
│   ├── architecture/
│   │   ├── domain-model.md
│   │   ├── state-machines.md
│   │   ├── api-design.md
│   │   ├── container-design.md
│   │   ├── threat-model.md
│   │   └── risks-and-edge-cases.md
│   ├── adr/
│   │   ├── ADR-001-framework-express-vs-nestjs.md
│   │   ├── ADR-002-orm-drizzle.md
│   │   ├── ADR-003-realtime-socketio.md
│   │   ├── ADR-004-frontend-single-app.md
│   │   ├── ADR-005-auth-jwt.md
│   │   └── ADR-006-qr-token-strategy.md
│   ├── cross-document-consistency-report.md
│   └── roadmap.md
│
├── infra/
│   ├── docker-compose.yml            # Local development
│   ├── docker-compose.prod.yml       # Production
│   └── nginx/
│       └── nginx.conf
│
├── .github/
│   └── workflows/
│       └── ci.yml                    # Lint + type-check + integration tests
│
├── .gitignore
├── .env.example
└── README.md
```

---

## Deferred Improvements — Phase 2+

The following items were identified during the pre-implementation architecture review and are intentionally deferred. None of them block the MVP. They are recorded here to prevent scope creep during Phase 1 implementation.

| Issue | Reason Deferred | Suggested Phase |
|---|---|---|
| Table transfer (move active session to different table) | Rare operational edge case; workaround is cancel + open new session | Phase 2 |
| Order timeout escalation / KDS audio alerts | Requires configurable thresholds and notification infrastructure | Phase 2 |
| Restaurant timezone field on entity | Analytics are Phase 2; no timezone-sensitive query exists in MVP | Phase 2 |
| Analytics date range timezone handling | No analytics in MVP | Phase 2 |
| API versioning strategy | No external API consumers in MVP; coordinated deploy is sufficient | Phase 2 |
| Bulk session close ("end of service" mode) | MVP targets small restaurants; manual close is acceptable | Phase 2 |
| Socket.IO Redis adapter for horizontal scaling | MVP is single-server; scaling is Phase 3 | Phase 3 |
| `ModifierGroup.is_required` vs `min_selections` cleanup | Minor ambiguity; implementer should use `min_selections >= 1` as the truth | Phase 2 |
| `Order.subtotal_snapshot` consistency enforcement | Derivable field; implementer must ensure it is always computed correctly at write time | Phase 1 (impl note, not doc change) |
| `ServiceRequest.notes` field for ASSISTANCE type | Improves UX; not required for core workflow | Phase 2 |
| Customer "My Orders" tab within session | Nice UX; workaround is listening to Socket.IO events from session join | Phase 2 |
| Menu search via `pg_trgm` GIN index | ILIKE is acceptable for MVP with <500 items | Phase 2 |
| `RestaurantTable.is_active` guard on session creation | Minor gap; add rule: session open rejected if `is_active = false` | Phase 1 (low risk) |
| `GuestDevice.display_name` deferral | No per-customer tracking in MVP; field can remain optional with no functional use | Phase 3 |
| Sequence diagrams for concurrent join, mark-paid, socket handshake | Documentation enhancement; does not change implementation | Phase 2 (docs) |
| TanStack Query ADR | Implementation detail; document when building the frontend module | Phase 1 (frontend milestone) |
| `must_change_password` restricted JWT enforcement | Add `restricted: true` claim; middleware rejects non-password-change requests with 403 | Phase 1 (auth milestone) |
| Offline fallback procedure documentation | Operational runbook; add to deployment docs | Phase 1 (deployment milestone) |
| Printer fallback for QR codes (show on screen) | Low-frequency need; workaround is downloading QR PNG on staff device | Phase 2 |
| Self-modification guard for MANAGER (own role/deactivation) | Edge case; add server-side check `if (target_id === requesting_user_id) return 403` | Phase 1 (staff management milestone) |
