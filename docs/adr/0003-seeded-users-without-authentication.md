# Seeded Users Table Without Authentication

Although authentication and user management are explicitly out of scope, we normalize bookers into a `users` table seeded with 15 active single-first-name users (using deterministic GUIDs) and expose `GET /v1/users`, with no endpoint to create or modify users. Referencing a foreign-keyed `booked_by_user_id` avoids inconsistent free-text booker strings, cleanly supports user-scoped booking views, and prepares the schema for future SSO/JWT integration without adding auth complexity to the assessment.

## Considered Options

- **Plain-text `booked_by` column on `bookings`**: Simplest initially, but allows typo/duplicate identities and makes `GET /v1/users/{userId}/bookings` unreliable.
- **Full user registration / authentication**: Explicitly out of scope for the assessment brief.
- **Seeded `users` table without auth (Chosen)**: Gives referential integrity and realistic user selection in the UI while keeping scope small.

## Consequences

- `DELETE` endpoints cannot enforce caller ownership without authentication; user-scoped authorization is deferred to future SSO/JWT integration and documented in the README.
- `409 Conflict` responses intentionally omit user IDs and names so error messages remain privacy-safe.
