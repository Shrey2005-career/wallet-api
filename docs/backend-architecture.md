# Backend architecture

Use Express for HTTP, the Node PostgreSQL driver (`pg`) for parameterized SQL, and nodemon for local development. Implement the routes and error codes in [the shared contract](shared-contracts.md).

## Proposed layout

| Path | Responsibility |
| --- | --- |
| `src/app.js` | Build the Express app, parse JSON, mount routes and map errors. Export the app for Supertest. |
| `src/server.js` | Start the HTTP listener. |
| `src/routes.js` | Validate request fields and format HTTP responses. |
| `src/wallet.js` | Create accounts, read balances, deposit and transfer. Own transaction boundaries. |
| `src/db.js` | Configure the connection pool from `DATABASE_URL`. |
| `sql/001_accounts.sql` | Create the users and wallets tables. |
| `test/transfers.test.js` | Exercise the HTTP API against a dedicated PostgreSQL test database. |

## Storage and money movement

Use two tables with snake_case column names.

| Table | Columns and constraints |
| --- | --- |
| `users` | `id UUID PRIMARY KEY`, `name TEXT NOT NULL CHECK (btrim(name) <> '')`, `created_at TIMESTAMPTZ NOT NULL DEFAULT now()` |
| `wallets` | `id UUID PRIMARY KEY`, `user_id UUID NOT NULL UNIQUE REFERENCES users(id)`, `balance_paise BIGINT NOT NULL DEFAULT 0 CHECK (balance_paise BETWEEN 0 AND 9007199254740991)`, `created_at` and `updated_at` both `TIMESTAMPTZ NOT NULL DEFAULT now()` |

Account creation inserts the user and their zero-balance wallet in one transaction and returns the wallet ID as the account ID. Set `updated_at = now()` in every balance update. Generate IDs with Node's `crypto.randomUUID()`. Convert returned BIGINT strings to numbers at the API boundary within the contract's range.

For deposits, use a single additive update guarded by `balance_paise <= 9007199254740991 - $1`, with `RETURNING id, balance_paise`. If it updates zero rows, check whether the account exists to distinguish a missing account from a balance limit.

For transfers, validate the input, then use PostgreSQL's default Read Committed isolation. Run the following sequence on one checked-out pool connection.

1. Begin a transaction. Lock both accounts with `SELECT id FROM wallets WHERE id IN ($1, $2) ORDER BY id FOR UPDATE`. Every transfer takes locks in that same UUID order, including transfers in opposite directions. Require two rows.
2. Debit with `UPDATE wallets SET balance_paise = balance_paise - $1, updated_at = now() WHERE id = $2 AND balance_paise >= $1 RETURNING id`. Zero rows means insufficient funds.
3. Credit the destination with the same upper-bound guard as a deposit. Zero rows means the credit exceeds the balance limit.
4. Commit before sending 204. Roll back on any rejection or failure before commit and release the connection in a finally block. A rejected credit must undo the debit.

## Local development and tests

Run PostgreSQL in Docker inside WSL. Publish the container port with `127.0.0.1:5433:5432` so the Windows PostgreSQL service can keep port 5432. Point the Windows Node process at `127.0.0.1:5433` through `DATABASE_URL`. Run npm and nodemon from PowerShell. Git Bash curl can exercise the same HTTP routes.

Use Supertest with the exported app and fresh accounts per test. All test amounts are in paise. Read both balances through the API after each transfer.

| Required case | Setup and action | Expected result |
| --- | --- | --- |
| Accepted | Deposit 1000 into A, leave B empty, transfer 300 from A to B | 204, A has 700 and B has 300 |
| Refused | Deposit 100 into A, leave B empty, request 101 from A to B | 409 with `INSUFFICIENT_FUNDS`, A still has 100 and B has 0 |

Optional stretches are a named Docker volume for durable storage, transactionally recorded idempotency keys, and a concurrent transfer test. For the latter, race two transfers of 80 from one account funded with 100 to two empty recipients. Expect one success, one refusal, a source balance of 20, and a combined balance of 100.
