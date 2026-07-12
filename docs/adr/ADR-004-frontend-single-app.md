# ADR-004: Frontend Architecture — Single React Application

**Status:** Accepted  
**Date:** 2026-07-08  
**Deciders:** Swaraj (lead engineer)

---

## Context

Orderly requires four distinct UI contexts:
1. **Customer ordering UI** — Mobile-first, no auth required for menu browsing
2. **Waiter dashboard** — Authenticated, real-time notifications
3. **Kitchen Display System (KDS)** — Authenticated, kitchen-scoped events
4. **Admin/Manager dashboard** — Authenticated, configuration and analytics

The question is whether these should be separate Vite apps in a monorepo, or a single React application with role-based routing.

## Decision

**One React application with role-based routes and lazy-loaded route groups.**

## Rationale

**Separate apps** would provide strict bundle isolation and independent deployment. The trade-offs for a solo developer are significant: four separate `vite.config.ts` files, four build pipelines, four Docker build steps, a shared component package requiring internal tooling (e.g. `pnpm workspaces` + a `packages/ui` directory with its own build), and a more complex CI workflow.

**One app with lazy loading** provides comparable bundle separation at runtime. React Router v6's lazy loading (`React.lazy()` + `Suspense`) means the customer UI loads only its code chunk when a customer navigates there. The admin dashboard chunk is never downloaded by a customer device.

From a security perspective, route-based code splitting does not provide meaningful access control — server-side RBAC is the authoritative enforcement, and lazy loading does not prevent a determined user from requesting another chunk. This is acceptable and correct: the security model is not based on keeping route code secret.

**Shared components** (buttons, modals, form elements, toast notifications) live in `src/shared/components/` without requiring a separate published package.

**Directory boundary.** The `src/customer/`, `src/waiter/`, `src/kitchen/`, and `src/admin/` directories create a clean code boundary. If bundle size or independent deployment ever becomes a real constraint (Phase 3+), these directories map directly to separate apps without a refactor of the component logic.

## Route Structure

```
/r/:restaurantSlug/t/:qrToken        → Customer UI (lazy-loaded)
/staff/login                          → Staff Login
/staff/waiter                         → Waiter Dashboard (lazy-loaded, WAITER + MANAGER)
/staff/kitchen                        → KDS (lazy-loaded, KITCHEN + MANAGER)
/staff/admin                          → Admin Dashboard (lazy-loaded, MANAGER only)
```

Route guards are implemented with a `PrivateRoute` component that validates the current staff JWT's role. Client-side route guards are a UX feature only. Server-side RBAC enforces access control.

## Consequences

- **Positive:** Single build pipeline, single deployment artifact. Simpler local development.
- **Positive:** Shared component library by default, no internal package management.
- **Negative:** A developer working on kitchen UI and waiter UI simultaneously could create an accidental cross-concern import. Mitigated by ESLint import rules and documented module boundaries.
