# ADR-001: Backend Framework — Express over NestJS

**Status:** Accepted  
**Date:** 2026-07-08  
**Deciders:** Swaraj (lead engineer)

---

## Context

The Orderly backend requires a Node.js + TypeScript HTTP framework. The two primary candidates are Express and NestJS.

## Decision

Use **Express with TypeScript**.

## Rationale

**NestJS** provides an opinionated module structure through its decorator-based dependency injection system. This structure is genuinely useful for large teams or applications where enforcing consistent conventions across many contributors is a priority. The framework makes decisions about module organisation, dependency injection, and lifecycle management so the team does not have to.

**Express** leaves these decisions to the developer. There is no enforced module system or DI container — the developer must explicitly decide how to structure modules, compose middleware, handle errors, and separate concerns. For a solo developer whose stated goal is to learn system design and backend architecture, working through these decisions deliberately is a primary learning outcome.

The choice of Express is not a statement that NestJS is inferior. It is a deliberate choice to maximise the educational value of the architecture decisions this project requires.

Additionally, Express's minimal surface area means lower cognitive overhead when debugging request handling, middleware execution order, and error propagation — all of which are important concepts to understand.

## Consequences

- **Positive:** Full visibility and control over module structure, middleware chain, and error handling.
- **Positive:** Lower initial boilerplate. Faster project setup.
- **Negative:** No framework enforcement of conventions. The project must maintain consistency through documented standards and linting rules.
- **Mitigation:** Module structure is documented in container-design.md. ESLint enforces import boundaries between layers.

## Alternatives Considered

- **NestJS:** A legitimate choice for production applications with larger teams. Rejected here because the framework abstracts the architectural decisions this project is intended to teach.
- **Fastify:** Similar philosophy to Express. Rejected — Express has a larger ecosystem and is more widely encountered in existing codebases.
- **Hono:** Designed for edge runtimes. Not suitable for a VPS-hosted monolith with WebSocket support.
