# ADR-003: Real-Time Communication — Socket.IO

**Status:** Accepted  
**Date:** 2026-07-08  
**Deciders:** Swaraj (lead engineer)

---

## Context

Orderly requires real-time server-to-client notifications for:
- Kitchen receiving new order alerts
- Customer seeing order status updates live
- Waiter seeing new orders, service requests, and items-ready alerts

All of these are server-to-client push events. Client-to-server communication (order placement, state transitions) uses REST.

## Options Evaluated

1. **Polling** — Client re-fetches on a fixed interval
2. **Server-Sent Events (SSE)** — Unidirectional HTTP push, browser-native
3. **Raw WebSockets (`ws`)** — Bidirectional, low-level
4. **Socket.IO** — WebSocket library with rooms, reconnection, and transport fallback

## Decision

Use **Socket.IO**, running within the same Node.js process as the Express API.

## Rationale

**Polling** introduces unnecessary latency for time-sensitive kitchen notifications. Even a 5-second poll interval is too slow for a busy dinner service and wastes server resources.

**SSE** is a good fit for unidirectional server-to-client push and is browser-native. Its primary limitation for Orderly is the absence of a server-side room or channel abstraction. The KDS needs to receive events for all orders at the restaurant; the waiter dashboard needs restaurant-scoped events; a customer device needs events scoped to their session. Implementing this routing manually with SSE requires a per-channel subscriber registry in application code — work that Socket.IO provides out of the box.

**Note on SSE connection limits:** Browser connection limits (~6 per origin in HTTP/1.1) apply per browser context per origin. They are not shared across physically separate devices. SSE would not create a restaurant-wide bottleneck. This was a misstatement in an earlier version of this document and is corrected here.

**Raw WebSockets** require manually implementing reconnection logic, room membership, and transport fallback. These are not trivial to implement correctly.

**Socket.IO** provides:
1. **Room abstraction.** `io.to('restaurant:X:kitchen').emit(event)` broadcasts to all authenticated kitchen staff. This maps directly to Orderly's notification model.
2. **Automatic reconnection.** The client reconnects automatically and fires a `connect` event, which triggers a REST re-fetch for state resynchronization.
3. **Transport fallback.** Falls back to HTTP long-polling in environments where WebSockets are blocked.
4. **In-process emission.** Socket.IO runs in the same process as Express. State transitions in service layer code emit events directly via `io.to(room).emit(...)`. No message queue or inter-process hop required.
5. **Authorization at handshake.** The socket connection is authenticated at the handshake phase, before any event processing. Room membership is derived server-side from the validated JWT.

## Architectural Rule

REST is the source of truth. Socket.IO events are delivery optimizations. Any client that misses a real-time event (due to reconnect, network issue, etc.) re-fetches current state via REST. The system is correct without real-time events; they exist to reduce polling latency.

## Future Scaling

If multiple API server instances are required, Socket.IO can be scaled with the Redis adapter. Redis is NOT part of the MVP. This is a Phase 3 concern.

## Consequences

- **Positive:** Room management, reconnection, and transport fallback provided by the library.
- **Positive:** In-process emission — no network hop for real-time notification from service layer.
- **Positive:** Authorization at handshake with server-derived room membership is cleaner than SSE subscriber management.
- **Negative:** Socket.IO adds a dependency. Acceptable.
- **Negative:** Horizontal scaling requires Redis adapter. Accepted for MVP — single server is sufficient.
