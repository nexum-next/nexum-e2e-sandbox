# Migration notes

## 001 — Feature flags (DB-104)

- **Impact.** Creates an empty `feature_flags` table without changing existing tables or data. Each flag has a unique name and is disabled by default.
- **Rollout order.** Apply migration `001-add-feature-flag.sql` before deploying any application version that reads or writes `feature_flags`. Confirm the table and its constraints are present before enabling those code paths.
- **Recovery.** If migration fails, stop rollout and check the schema and migration state before retrying. If the migration succeeded but the application must be rolled back, roll back the application first and leave the new table in place to preserve flag data.

## 002 — Flag owner (DB-105)

- **Impact.** Adds a nullable `owner` column to `feature_flags`. Existing rows keep `NULL`; no data is rewritten.
- **Rollout order.** Apply migration `002-flag-owner.sql` before deploying code that reads or writes `owner`.
- **Recovery.** If the application must be rolled back, roll back the application first and leave the column in place.
