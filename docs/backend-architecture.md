# Backend architecture

Use Express for HTTP, the Node PostgreSQL driver (`pg`) for parameterized SQL, and nodemon for local development. Implement the routes and error codes in [the shared contract](shared-contracts.md).

## Layout

| Path | Responsibility |
| --- | --- |
| `src/app.js` | Build the Express app, parse JSON, mount routes and map errors. Export the app for Supertest. |
| `src/server.js` | Start the HTTP listener. |
| `src/routes.js` | Validate request fields and format HTTP responses. |
| `src/wallet.js` | Create accounts, read balances, deposit and transfer. Own transaction boundaries. |
| `src/db.js` | Configure the connection pool from `DATABASE_URL`. |
| `src/idempotency.js` | Claim a key, execute a wallet operation and store or replay its HTTP response. |
| `sql/001_accounts.sql` | Create the users and wallets tables. |
| `sql/002_idempotency.sql` | Create the shared deposit and transfer key table. |
| `test/transfers.test.js` | Exercise the HTTP API against a dedicated PostgreSQL test database. |

## Storage and money movement

The account and wallet tables hold the ledger balances.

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
4. Commit before sending 204. For an unkeyed transfer, roll back the transaction on rejection or failure. The transaction helper releases the connection in a finally block and discards it if rollback fails.

## Keyed writes

Routes validate the optional `Idempotency-Key` header (1–255 characters) and request fields before claiming a key. The SHA-256 input is a JSON array with a fixed field order. Deposits use `["deposit", accountId, amountPaise]`. Transfers use `["transfer", fromAccountId, toAccountId, amountPaise]`. UUIDs are lowercase and amounts are validated integers.

Under Read Committed, a transaction inserts the key and fingerprint into `idempotency_records` using `ON CONFLICT (key) DO NOTHING RETURNING key`. The primary key coordinates simultaneous claims across both routes. A competing insert waits for the owner. If the owner rolls back, the waiter can claim the key. If the owner commits, a separate SELECT sees the committed fingerprint, status and JSON body. Matching requests replay that response. A different fingerprint produces `409 IDEMPOTENCY_KEY_REUSED` and leaves the original record intact.

The owner sets a savepoint after inserting the claim. Every wallet query and the final response update use the same checked-out connection. For a missing account, insufficient funds or a balance-limit rejection, the owner rolls back to the savepoint, undoing any debit, then stores the rejection. Successes store the original deposit balance or a 204 with a SQL NULL body. The outer transaction commits before the route sends the response. Unexpected failures roll back the entire transaction, including its claim. Records include a creation timestamp and have no expiration policy.

## Local development and tests

Run PostgreSQL in Docker inside WSL. Publish the container port with `127.0.0.1:5433:5432` so the Windows PostgreSQL service can keep port 5432. Point the Windows Node process at `127.0.0.1:5433` through `DATABASE_URL`. Run npm and nodemon from PowerShell. Git Bash curl can exercise the same HTTP routes.

Use Supertest with the exported app and fresh accounts per test. All test amounts are in paise. Read both balances through the API after each transfer.

| Required case | Setup and action | Expected result |
| --- | --- | --- |
| Accepted | Deposit 1000 into A, leave B empty, transfer 300 from A to B | 204, A has 700 and B has 300 |
| Refused | Deposit 100 into A, leave B empty, request 101 from A to B | 409 with `INSUFFICIENT_FUNDS`, A still has 100 and B has 0 |

The concurrent transfer test races two transfers of 80 from one account funded with 100 to two empty recipients. It verifies one success, one refusal, a source balance of 20, and a combined balance of 100. Keyed-write tests also check concurrent duplicate deposits, replay after balances change, and rollback after a database error.
