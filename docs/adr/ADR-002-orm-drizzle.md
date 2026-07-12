# ADR-002: ORM — Drizzle over Prisma and TypeORM

**Status:** Accepted  
**Date:** 2026-07-08  
**Deciders:** Swaraj (lead engineer)

---

## Context

The backend requires a database access layer for PostgreSQL. Options evaluated: Prisma, Drizzle, TypeORM, and raw SQL via `pg`.

## Decision

Use **Drizzle ORM** with `drizzle-kit` for migration generation.

## Rationale

**Drizzle's schema-as-TypeScript-code** means the database schema is defined in the same TypeScript source as the application. Types flow from the schema definition to query return values automatically, with no separate code generation step required at runtime.

Drizzle's query API is designed to mirror SQL's structure. A Drizzle query reads close to the SQL it generates. This is educationally valuable: the developer can reason about what the database is doing, understand index usage, and build PostgreSQL intuition.

Migrations are generated as **plain SQL files** by `drizzle-kit`. The developer reads and understands every `ALTER TABLE` and `CREATE INDEX` before applying it. This directness is a significant advantage for a project where understanding the database layer is an explicit goal.

**Prisma** is a well-engineered ORM with an excellent developer experience. Its Prisma Client abstracts the query layer behind a generated API, which reduces the visibility of exactly what SQL is being issued. This is a reasonable trade-off for teams that prioritise speed of development over database-layer transparency. For a project where building PostgreSQL intuition is a stated objective, this abstraction is a trade-off rather than a purely positive feature.

**TypeORM** has documented footguns with complex relation configurations (unintended eager loading, N+1 queries from relation traversal) that make it less suitable for a carefully designed relational model.

**Raw `pg`** provides maximum transparency but requires manually managing TypeScript types for every query. Drizzle provides approximately the same query visibility with full type safety.

## Consequences

- **Positive:** Type-safe queries, SQL-visible query builder, readable SQL migration files.
- **Positive:** No runtime code generation step — fast server startup.
- **Negative:** Drizzle is a relatively newer library. Some advanced query patterns (complex aggregations, window functions) require dropping to the `sql` template tag for raw SQL. This is acceptable and provides direct SQL learning opportunities.

## Alternatives Considered

- **Prisma:** Strong DX with generated types. Trade-off is reduced SQL visibility. Not chosen for this project's learning goals.
- **TypeORM:** Mature but has relation configuration footguns. Not chosen.
- **Raw `pg`:** Full SQL control; rejected because maintaining manual type safety is error-prone and tedious without proportional educational benefit.
