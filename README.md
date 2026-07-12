# Orderly

> **QR-based restaurant ordering and service coordination platform**

Orderly digitises the restaurant ordering workflow end-to-end. Customers scan a table QR code, browse the menu, place orders, and track status in real time — no app download, no account, no friction. Waiters, kitchen staff, and managers each get dedicated dashboards built for their specific workflows.

Built as a portfolio project demonstrating production-grade full-stack engineering: system design, domain modelling, real-time architecture, security, and deployment.

---

## The Problem

Restaurant coordination breaks down repeatedly in the same ways:

- Customers wait 10–15 minutes for a waiter to notice them
- Orders are misheard and must be re-taken
- Kitchen has no visibility into what is pending vs. served
- Requesting the bill wastes another 5–10 minutes
- Managers see operational state only in end-of-day reports

These failures compound during peak hours — exactly when the cost is highest.

---

## The Solution

Orderly gives every participant in the restaurant a real-time view of what is happening:

| Actor | What Orderly Does For Them |
|---|---|
| **Customer** | Scan QR → browse menu → order → track status → see bill. No app, no account. |
| **Waiter** | Dashboard showing all active tables, pending orders, service requests, and ready-to-serve items. |
| **Kitchen** | Kitchen Display System (KDS) showing incoming orders sorted by elapsed time. Tap to update status. |
| **Manager** | Menu management, staff accounts, live table overview, basic sales analytics. |

---

## Project Status

🏗️ **Phase: Architecture Design** — Implementation has not started. All architecture decisions are reviewed and documented before code is written.

---

## Technology Stack

| Layer | Technology | Why |
|---|---|---|
| Frontend | React + TypeScript + Vite | Component model maps well to role-based dashboards; fast HMR |
| Styling | Vanilla CSS + CSS Modules | Full control, no framework lock-in |
| Frontend State | TanStack Query | Server state caching, background refetch, stale-while-revalidate |
| Backend | Node.js + Express + TypeScript | Transparent architecture; deliberate structure without framework prescription |
| ORM | Drizzle ORM | Type-safe, SQL-visible query builder; plain SQL migration files |
| Database | PostgreSQL 16 | Strongly relational domain; partial unique indexes; ACID transactions |
| Real-time | Socket.IO | Room abstraction, automatic reconnection, transport fallback |
| Auth | JWT (15 min) + DB-backed refresh sessions (7 days) + bcrypt | Revocable staff sessions; frictionless anonymous guest tokens |
| Validation | Zod | TypeScript-first schema validation, shared between client and server |
| Logging | Pino | Structured JSON logs; fast; request correlation IDs |
| Testing | Vitest + Supertest + Playwright | Unit, integration, and end-to-end coverage |
| Containerisation | Docker + Docker Compose | Consistent dev and production environments |
| CI | GitHub Actions | Lint, type-check, and integration tests on every push |
| Reverse Proxy | Nginx | TLS termination, static SPA serving, WebSocket proxying |
| Deployment | Single VPS (DigitalOcean / Hetzner) | Simple, cost-effective, educational |

---

## Architecture Overview

### System Design

```
Customer Browser ──┐
Staff Browser    ──┤──► Nginx (TLS + static) ──► Express API + Socket.IO ──► PostgreSQL
                   │         (HTTPS / WSS)              (REST + real-time)
```

**One modular monolith.** Express API and Socket.IO run in the same Node.js process. No microservices, no message queue in MVP. Clear domain module boundaries are maintained in code.

### Frontend

One React application with role-based lazy-loaded routes:

```
/r/:restaurantSlug/t/:qrToken  →  Customer ordering UI   (public)
/staff/login                   →  Staff login
/staff/waiter                  →  Waiter dashboard        (WAITER, MANAGER)
/staff/kitchen                 →  Kitchen Display System  (KITCHEN, MANAGER)
/staff/admin                   →  Admin dashboard         (MANAGER)
```

Each route group is a separately lazy-loaded chunk. A customer device never downloads waiter or admin code.

### Real-Time Design

Socket.IO rooms map directly to Orderly's notification model:

| Room | Who Listens | What They Receive |
|---|---|---|
| `restaurant:{id}:kitchen` | Kitchen staff | New orders, cancellations |
| `restaurant:{id}:waiter` | Waiters | New orders, service requests, items ready |
| `session:{id}` | Customer devices at that table | Order state updates, bill generated |

**REST is the source of truth.** Socket.IO events reduce polling latency — they do not replace REST. Every client re-fetches state from REST on reconnect.

### Key Domain Design Decisions

- **Snapshot pricing**: OrderItem stores price at submission time. Menu price changes never affect existing orders or bills.
- **Session-scoped guest tokens**: No customer account needed. Guest JWT is tied to a specific `GuestDevice` record in one `TableSession`. Revocable by staff.
- **Atomic bill closure**: `POST /bills/{id}/mark-paid` transitions Payment → CAPTURED, Bill → PAID, and TableSession → CLOSED in a single database transaction. No intermediate inconsistent states.
- **Idempotent order placement**: Client generates a UUID per submission and reuses it on retries. Database unique constraint on `(session_id, idempotency_key)` prevents duplicate orders regardless of network retries.
- **Partial unique indexes** enforce business invariants at the database level:
  - At most one active session per table: `UNIQUE (table_id) WHERE state IN ('OPEN','ACTIVE','BILL_REQUESTED')`
  - At most one non-voided bill per session: `UNIQUE (session_id) WHERE state != 'VOIDED'`

---

## Core Workflows

### Customer Journey
1. Sit down → scan QR code on table
2. Menu loads instantly in the browser (no login)
3. Browse categories, filter by dietary tags, view modifiers
4. Add items to local cart → place order
5. Watch order status update live: `PLACED → ACCEPTED → PREPARING → READY → SERVED`
6. Request bill → see itemised breakdown → waiter collects payment

### Kitchen Workflow
1. New order arrives → KDS card appears with table, items, modifiers, notes, elapsed time
2. Tap **Accept** → **Preparing** → **Ready**
3. Waiter is notified; delivers items; marks **Served**
4. Toggle item unavailability in real time (stops item appearing on customer menu)

### Session Lifecycle
```
OPEN  ──(first customer joins)──►  ACTIVE  ──(bill requested)──►  BILL_REQUESTED
  │                                   │                                  │
  └──(cancelled before join)──► CANCELLED    ◄──(waiter reopens)──┘     │
                                                                          └──(payment confirmed)──► CLOSED
```

---

## Security Model

| Concern | Mechanism |
|---|---|
| Staff authentication | JWT access tokens (15 min) + database-backed refresh sessions (7 days) |
| Guest authentication | Session-scoped JWT (12 hr) + `GuestDevice` revocation check on every request |
| Authorisation | Server-side RBAC on every route; role derived from database at login, never from client input |
| QR security | `qr_token` is a table locator (256-bit entropy). Optional per-session code (`QR_PLUS_SESSION_CODE` mode) prevents remote joins. |
| IDOR prevention | Every query scoped by `restaurantId` from JWT — never from request params |
| Idempotency | Client UUID + DB unique constraint; prevents duplicate orders on retry |
| Input validation | Zod schemas on all request bodies before any business logic runs |
| SQL injection | Drizzle ORM parameterised queries only; no raw string concatenation |
| XSS | React's default HTML encoding; no `dangerouslySetInnerHTML` on user content; CSP headers |
| CSRF | `Authorization: Bearer` headers (not cookies) for staff APIs; `httpOnly SameSite=Strict` cookies for refresh tokens |
| Rate limiting | Login (5/15 min/IP), guest join attempts, order placement (per device + per session) |

---

## Documentation

All architecture and product documentation is in `docs/`.

| Document | Description |
|---|---|
| [Vision](docs/product/vision.md) | Problem statement and design principles |
| [Personas](docs/product/personas.md) | Customer, waiter, kitchen staff, manager |
| [User Flows](docs/product/user-flows.md) | End-to-end user journeys |
| [Business Rules](docs/product/business-rules.md) | Explicit constraints and permissions |
| [Domain Model](docs/architecture/domain-model.md) | All entities, relationships, and lifecycle |
| [State Machines](docs/architecture/state-machines.md) | Session, order, payment, bill, service request |
| [API Design](docs/architecture/api-design.md) | REST endpoints and Socket.IO events |
| [Container Design](docs/architecture/container-design.md) | System context, containers, deployment |
| [Threat Model](docs/architecture/threat-model.md) | Security analysis and mitigations |
| [Risks & Edge Cases](docs/architecture/risks-and-edge-cases.md) | Technical risks and edge case handling |
| [Roadmap](docs/roadmap.md) | Milestone plan, tech stack, repository structure |

### Architecture Decision Records

| ADR | Decision |
|---|---|
| [ADR-001](docs/adr/ADR-001-framework-express-vs-nestjs.md) | Express over NestJS — transparency of architectural decisions |
| [ADR-002](docs/adr/ADR-002-orm-drizzle.md) | Drizzle ORM — SQL-visible, type-safe, plain SQL migrations |
| [ADR-003](docs/adr/ADR-003-realtime-socketio.md) | Socket.IO — rooms, reconnection, transport fallback |
| [ADR-004](docs/adr/ADR-004-frontend-single-app.md) | Single React app with role-based lazy-loaded routes |
| [ADR-005](docs/adr/ADR-005-auth-jwt.md) | JWT + database-backed refresh sessions |
| [ADR-006](docs/adr/ADR-006-qr-token-strategy.md) | Permanent QR token + optional session code |

---

## Repository Structure

```
orderly/
├── apps/
│   ├── api/                     # Node.js + Express + Socket.IO backend
│   │   └── src/
│   │       ├── modules/         # Domain modules (auth, sessions, orders, billing…)
│   │       ├── middleware/      # Auth, RBAC, validation, error handling, rate limiting
│   │       └── lib/             # DB client, logger, Socket.IO server, error classes
│   └── web/                     # React + TypeScript frontend
│       └── src/
│           ├── customer/        # Customer ordering UI
│           ├── waiter/          # Waiter dashboard
│           ├── kitchen/         # Kitchen Display System
│           ├── admin/           # Manager dashboard
│           └── shared/          # Shared components, hooks, API client, types
├── docs/                        # All architecture and product documentation
├── infra/                       # Docker Compose files, Nginx config
└── .github/workflows/           # GitHub Actions CI
```

---

## Development Roadmap

| Phase | Scope | Timeline |
|---|---|---|
| **Phase 1 — MVP** | Complete ordering workflow: auth, menu, ordering, KDS, waiter dashboard, billing, deployment | Months 1–3 |
| **Phase 2 — Payments** | Razorpay/Stripe integration, webhooks, full payment state machine, analytics, email | Months 4–5 |
| **Phase 3 — Scale** | Multi-tenancy, bill splitting, item-level cancellation, PWA, POS integration | Month 6+ |

---

## License

MIT
