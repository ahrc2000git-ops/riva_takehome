# Explicit SQL with Dapper and Idempotent Startup Initializer

We use `Npgsql` + `Dapper` with explicit parameterized SQL in the repository layer and an idempotent startup `DatabaseInitializer` (`CREATE EXTENSION IF NOT EXISTS`, `CREATE TABLE IF NOT EXISTS`, `INSERT ... ON CONFLICT DO NOTHING`) instead of EF Core or a versioned migration tool like DbUp/Flyway. Explicit SQL keeps PostgreSQL-specific primitives (`tstzrange`, `EXCLUDE USING gist`, `btree_gist`, and exact SQLSTATE error codes) completely visible and free of ORM translation surprises, while the idempotent initializer keeps the repository small, zero-setup for reviewers, and identical across Docker Compose and Testcontainers integration tests.

## Considered Options

- **EF Core + EF Migrations**: Adds ORM abstraction overhead and requires raw SQL migrations anyway for PostgreSQL GiST exclusion constraints.
- **Npgsql + DbUp / Flyway**: Stronger for evolving production schemas over time, but adds extra migration tooling for a small take-home schema; noted in the README under next steps.
- **Npgsql + Dapper + Idempotent Startup SQL (Chosen)**: Minimal dependencies, transparent SQL, and single source of truth in C# (rather than Docker `initdb.d` scripts).

## Consequences

- Schema evolution in production would require introducing a forward-only migration runner (e.g., DbUp or Flyway).
- All table constraints (`CHECK`, `FOREIGN KEY`, `EXCLUDE USING gist`) must be defined inline inside `CREATE TABLE IF NOT EXISTS` so repeated startups remain idempotent.
