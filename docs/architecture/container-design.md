# Orderly — System Context and Container Design

---

## System Context Diagram

```mermaid
C4Context
    title Orderly — System Context

    Person(customer, "Customer", "Scans table QR and places orders via browser")
    Person(waiter, "Waiter", "Manages tables, serves orders, handles bills")
    Person(kitchen, "Kitchen Staff", "Views orders on KDS and updates status")
    Person(manager, "Manager", "Configures restaurant, staff, and menu")

    System(orderly, "Orderly", "QR-based restaurant ordering and coordination platform")

    System_Ext(pg, "PostgreSQL", "Relational database — authoritative data store")
    System_Ext(payment, "Payment Provider (Phase 2)", "Razorpay or Stripe — handles payments")
    System_Ext(qr, "QR Code Library", "Generates QR code images from table tokens")
    System_Ext(email, "Email Service (Phase 2)", "Staff password reset")

    Rel(customer, orderly, "Scans QR, browses menu, places orders, tracks status")
    Rel(waiter, orderly, "Views table dashboard, serves orders, closes sessions")
    Rel(kitchen, orderly, "Views KDS, accepts/marks orders")
    Rel(manager, orderly, "Configures restaurant, manages staff, views analytics")
    Rel(orderly, pg, "Reads and writes all persistent data")
    Rel(orderly, payment, "Creates payment orders, receives webhooks (Phase 2)")
    Rel(orderly, qr, "Generates QR images for table tokens")
    Rel(orderly, email, "Sends password reset emails (Phase 2)")
```

---

## Container Design

```mermaid
C4Container
    title Orderly — Container Diagram

    Person(customer, "Customer")
    Person(staff, "Waiter / Kitchen / Manager")

    Container(spa, "React SPA", "React + TypeScript + Vite", "Single application with role-based lazy-loaded views:\n- Customer ordering UI\n- Waiter dashboard\n- Kitchen Display System\n- Admin dashboard")

    Container(api, "Orderly API Server", "Node.js + TypeScript + Express", "REST API + Socket.IO server.\nModular monolith with clear domain boundaries.\nHandles all business logic and real-time events.")

    ContainerDb(db, "PostgreSQL", "PostgreSQL 16", "All relational data:\nrestaurants, tables, sessions, orders, menus, bills, staff, refresh sessions")

    System_Ext(payment, "Payment Provider (Phase 2)")

    Rel(customer, spa, "Opens in browser via QR code URL")
    Rel(staff, spa, "Opens in browser on dashboard device")
    Rel(spa, api, "HTTPS REST API calls")
    Rel(spa, api, "Socket.IO WebSocket connection (same server)")
    Rel(api, db, "Queries via Drizzle ORM")
    Rel(payment, api, "Webhook callbacks (Phase 2)")
```

---

## Frontend Architecture Decision: One App vs. Multiple Apps

**Question:** Should the Customer UI, Waiter Dashboard, Kitchen Display, and Admin Dashboard be separate Vite apps, or one app with role-based routes?

| Approach | Pros | Cons |
|---|---|---|
| Separate apps (monorepo) | Independent deployment, smaller per-audience bundles, clear separation | Four build configs and pipelines, shared components require an internal package, higher boilerplate for a solo developer |
| Single app with role-based routes | One build pipeline, shared component library by default, one deployment | Slightly larger total bundle (mitigated by lazy loading), route guards required |

**Decision: One React application with role-based routes and lazy-loaded route groups.**

Rationale:
- As a solo developer, maintaining four separate Vite configurations, build pipelines, and deployment units adds friction without proportional benefit at this stage.
- React Router v6 lazy loading splits the bundle by route group. A customer loading the menu loads only the customer route chunk. The admin dashboard only loads when a manager navigates there.
- Shared components live in one place without needing a separate published package.
- Role-based `PrivateRoute` guards at the router level enforce access control. Server-side is the authoritative enforcement.
- The directory structure (`src/customer/`, `src/waiter/`, etc.) creates a clean split boundary if the app needs to be separated later.

**Route structure:**
```
/r/:restaurantSlug/t/:qrToken       → Customer UI (public, no auth required for menu)
/staff/login                         → Staff Login
/staff/waiter                        → Waiter Dashboard (WAITER, MANAGER)
/staff/kitchen                       → Kitchen Display System (KITCHEN, MANAGER)
/staff/admin                         → Admin Dashboard (MANAGER)
```

---

## Backend Architecture Decision: Express vs. NestJS

**Question:** Express or NestJS for the API server?

| Factor | Express | NestJS |
|---|---|---|
| Architecture | You define the module structure | Provides an opinionated module structure |
| Learning curve | Low; familiar Node.js patterns | Moderate (decorators, dependency injection) |
| Boilerplate | Minimal | Significant per-module setup |
| TypeScript support | Good with `@types/express` | Native; first-class |
| Ecosystem | Very mature | Mature |
| Project size fit | Well-suited for a clearly structured monolith | Better for larger teams or applications that benefit from enforced conventions |

**Decision: Express with TypeScript.**

Rationale:
- Express requires the developer to deliberately define the module structure, middleware chain, routing, and error handling. Working through these decisions is a valuable learning outcome for this project.
- NestJS provides an opinionated module structure through its decorator-based DI system, which is genuinely useful for large teams or complex applications. For a solo learning project, however, the value of *reasoning through* architectural decisions outweighs the value of having them enforced by a framework.
- Both are legitimate choices for production Node.js backends. Express is chosen here specifically because the transparency of its structure supports the project's educational goals.

The project uses a clear layered architecture:
```
src/
├── modules/               # Domain modules
│   └── orders/
│       ├── orders.router.ts
│       ├── orders.service.ts
│       ├── orders.repository.ts
│       └── orders.types.ts
├── middleware/            # Auth, RBAC, validation, error handling, rate limiting
├── lib/                   # Shared utilities (db, logger, realtime, errors)
└── app.ts
```

---

## ORM Decision: Drizzle vs. Prisma vs. TypeORM vs. Raw SQL

| Factor | Drizzle | Prisma | TypeORM | Raw SQL |
|---|---|---|---|---|
| TypeScript safety | Excellent (schema-as-code) | Excellent (generated types) | Good | Manual |
| SQL visibility | High — query builder mirrors SQL | Lower — Prisma Client abstracts the query shape | Medium | Full |
| Migration strategy | Explicit SQL files (drizzle-kit) | Schema-driven with less direct control | Schema or manual | Full control |
| Complex queries | SQL-like, composable | Straightforward for common patterns; verbose for complex joins | Moderate | Unlimited |
| Performance | Near-raw SQL | Near-raw SQL | Good | Optimal |
| Ecosystem maturity | Newer, actively growing | Very mature, large community | Mature | N/A |

**Decision: Drizzle ORM.**

Rationale:
- Drizzle's schema-as-TypeScript-code provides full type safety while keeping queries visibly SQL-shaped. The developer sees — and therefore learns — what the actual database query is doing.
- Migrations are generated as plain SQL files by `drizzle-kit`. The developer reads and understands each migration before applying it.
- Prisma Client is a well-engineered abstraction that provides an excellent developer experience. Its trade-off is that the mapping from Prisma schema to generated SQL is less directly visible, which reduces the opportunity to build PostgreSQL intuition.
- TypeORM has well-known footguns with complex relation configurations.
- Raw SQL provides maximum transparency but requires manual type management. Drizzle gives most of the transparency with type safety.

---

## Real-Time Communication Decision: Socket.IO

**Options evaluated:**
1. **Polling** — Client re-fetches on a timer
2. **Server-Sent Events (SSE)** — Unidirectional server-to-client push, HTTP-based
3. **Raw WebSockets (`ws`)** — Bidirectional, no abstraction
4. **Socket.IO** — WebSocket library with reconnection, rooms, and transport fallback

**Decision: Socket.IO, running within the same Node.js process as the Express API.**

**Note on SSE connection limits:** The earlier rationale stated that SSE connection limits (~6 per origin in HTTP/1.1) would be a bottleneck across multiple restaurant devices. This was inaccurate. Browser connection limits are per browser context per origin — each physical device has its own limit. SSE is not inherently limited across separate devices. The correction is documented here.

**Actual reasons for choosing Socket.IO over SSE:**
1. **Room abstraction.** Socket.IO's room concept maps directly to Orderly's notification model: kitchen room, waiter room, session room. Emitting an event to all members of `restaurant:{id}:kitchen` is a single `io.to(room).emit(...)` call. Replicating this with SSE would require managing a per-room subscriber registry manually.
2. **Automatic reconnection.** Socket.IO handles disconnection, reconnection, and exponential backoff automatically. The client receives a `connect` event on reconnect, which triggers a REST re-fetch for state resynchronization.
3. **Transport fallback.** In environments where WebSockets are blocked (some corporate networks, certain proxies), Socket.IO falls back to HTTP long-polling transparently.
4. **In-process emission.** Since Socket.IO runs within the same Node.js process as Express, state transitions in service layer code can emit real-time events with `io.to(room).emit(...)` directly. No message queue or inter-process communication is needed.

**Authorization:** Socket.IO connections are authenticated at the handshake. The client never specifies rooms. Server derives room membership from the validated JWT. See api-design.md for the full authorization design.

**Future scaling:** If the application requires multiple API server instances, Socket.IO can be scaled using the Redis adapter. Redis is NOT added in MVP.

---

## Deployment Architecture (MVP)

```mermaid
graph TB
    subgraph VPS["Cloud VPS (DigitalOcean / Hetzner)"]
        subgraph docker["Docker Compose"]
            api["orderly-api\n(Node.js + Express + Socket.IO)"]
            db["postgres\n(PostgreSQL 16)"]
            nginx["nginx\n(reverse proxy + TLS + static files)"]
        end
    end

    client["Customer Browser\n(Smartphone)"] -->|HTTPS + WSS| nginx
    staff["Staff Browser\n(Tablet / Desktop)"] -->|HTTPS + WSS| nginx
    nginx -->|HTTP + WS| api
    api -->|TCP| db
```

- **Nginx** handles TLS termination (Let's Encrypt via Certbot), serves the pre-built React SPA as static files, and reverse-proxies all `/api/*` and WebSocket upgrade requests to the API container.
- **One Docker Compose** file for local development; one for production (secrets injected via environment variables, not committed files).
- **No Kubernetes.** Single VPS, single Compose stack. This is the correct MVP approach.
- **Database backups** via a `pg_dump` cron job inside the `postgres` container (or a sidecar) to an object store (e.g. DigitalOcean Spaces or Backblaze B2).
