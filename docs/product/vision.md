# Orderly — Product Vision

## Problem Statement

Restaurant dining experiences suffer from a recurring set of coordination failures between customers, waiters, kitchen staff, and managers.

Customers wait unnecessarily long for a waiter to notice them, for orders to be taken, for order corrections when verbal communication fails, and for the bill. Waiters spend disproportionate time on avoidable trips — re-taking orders, clarifying misheard items, fetching bills, and relaying kitchen status. Kitchen staff receive ambiguous or incomplete orders, and have limited visibility into what has been served versus what is still pending. Managers lack real-time operational insight and rely on end-of-day summaries to understand how the restaurant is performing.

These problems compound at busy times when the cost of coordination failures is highest.

**Orderly** addresses this by digitizing the ordering and communication workflow inside a restaurant, without removing restaurant staff from the process.

The insight is that a smartphone-based ordering system does not need an app download, a mandatory account, or any complex customer onboarding. Every customer already has a smartphone. Every table can have a unique QR code. The browser is enough.

---

## Core Design Principles

1. **Frictionless for customers.** No app download. No account required. QR → menu → order in under a minute.
2. **Respectful of staff.** Orderly improves staff coordination — it does not bypass them. The waiter remains in the loop. The kitchen gets a structured display, not a flood of paper.
3. **Accurate at all times.** What the customer orders, what the kitchen prepares, and what the bill reflects must always agree. Snapshot pricing and immutable order history enforce this.
4. **Operationally observable.** The restaurant manager must be able to see what is happening in real time, not just through end-of-day reports.
5. **Extensible, not overbuilt.** The MVP must demonstrate the full workflow. Complexity (split billing, multiple branches, analytics dashboards) is deferred until core reliability is proven.

---

## What Orderly Is Not

- Orderly is **not a self-service kiosk replacement**. Customers can still call a waiter at any time.
- Orderly is **not a payment gateway** in the MVP. Payment infrastructure is architected but not activated until Phase 2.
- Orderly is **not a table reservation system** in the MVP.
- Orderly is **not a POS system**. It can be designed to integrate with a POS later, but is not one itself.
- Orderly is **not a loyalty or marketing platform** in the MVP.
