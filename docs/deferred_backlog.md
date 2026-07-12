# Orderly — Technical Backlog & Deferred Improvements

The following improvements and feature additions are intentionally deferred to Phase 2 or Phase 3. They represent valuable insights raised during the architecture review but do not block the initial MVP implementation.

| Issue | Description | Reason Deferred | Suggested Phase |
|---|---|---|---|
| **Table Transfer** | Moving an active table session (and associated orders/bill) to a different table. | Rare operational edge case. Workaround: waiter cancels the old session and opens a new one. | Phase 2 |
| **KDS Alerting** | Order timeout alerts and KDS audio notifications. | Adds setup complexity; simple elapsed time display is sufficient for MVP validation. | Phase 2 |
| **Timezone Support** | Adding a `timezone` field to `Restaurant` and configuring datetime inputs. | All analytics are deferred; simple UTC storage is sufficient for MVP local server use. | Phase 2 |
| **API Versioning** | Prefixing REST routes with version numbers (e.g. `/v1/`). | Single React SPA deployed atomically with backend; no public API clients in MVP. | Phase 2 |
| **Bulk Session Close** | Single manager endpoint to close all open sessions at once. | MVP targets smaller venues (<30 tables); manual close per session is manageable. | Phase 2 |
| **Horizontal Scaling** | Socket.IO Redis adapter and Redis-backed state replication. | Single VPS instance with Docker Compose is sufficient; no cluster scalability requirements for MVP. | Phase 3 |
| **Modifier Validation** | Cleaning up overlapping `is_required` and `min_selections` fields. | Minor code-level validation issue. Implementer should treat `min_selections >= 1` as the source of truth. | Phase 2 |
| **Diner Notes** | Optional customer notes on assistance service requests. | Nice-to-have UI detail; core workflows function correctly with plain assistance pings. | Phase 2 |
| **Session Order View** | Letting customers see all historical orders placed by other devices in their session. | Workaround: Socket.IO events keep client state sync'd; a full DB-backed history can be added later. | Phase 2 |
| **Menu Search Index** | Optimized pg_trgm indices on menu search text queries. | Menus are small (<500 items); standard SQL `ILIKE` is fast enough. | Phase 2 |
| **Display Name Removal** | Removing the unused `GuestDevice.display_name` field. | Field is already optional; leaving it blank does not affect any workflows. | Phase 3 |
| **Sequence Diagrams** | Mermaid sequence flow charts for complex transactions. | Documentation enhancement only; does not affect codebase correctness. | Phase 2 (docs) |
| **TanStack Query ADR** | Documenting caching strategies and cache invalidation on socket messages. | Development detail; will be documented within code and frontend folders. | Phase 1 (dev) |
| **Restricted JWTs** | Rejecting non-auth API requests when `must_change_password` is set. | Simple middleware logic. Will be implemented as part of the Phase 1 auth milestone. | Phase 1 (auth) |
| **Self-Modification Guard** | Preventing managers from deactivating or changing their own staff role. | Basic safety check; simple route handler logic to be added during Phase 1 staff setup. | Phase 1 (dev) |
| **Table Status Check** | Rejecting session creation if table is inactive. | Minor data check; simple condition check during Phase 1 session setup. | Phase 1 (dev) |
