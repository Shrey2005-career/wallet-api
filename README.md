# Wallet API

An Express and PostgreSQL backend for creating wallets, reading balances, making deposits, and transferring integer paise. See [the API contract](docs/shared-contracts.md) for request and response examples.

## Start the complete application

Run the commands from the repository root with Docker and the Compose plugin installed. On Windows, use a WSL shell if Docker runs there. For a new checkout, copy `.env.example` to `.env` once (`Copy-Item .env.example .env` in PowerShell).

Set `POSTGRES_PASSWORD` in `.env` to a local password. For an existing volume, use its existing password. For host development and tests, also replace the password placeholders in `DATABASE_URL` and `TEST_DATABASE_URL`; percent-encode special characters in those URLs. The containers receive the password at runtime.

```sh
docker compose up --build
```

Open [Wallet Demo](http://localhost:3000/) once Express reports that it is listening. Compose waits for PostgreSQL to accept TCP connections. The app then applies the existing migrations before starting Express. Inside Compose it connects to `postgres:5432`. The host can reach PostgreSQL on `localhost:5433`.

Press Ctrl+C to stop the foreground stack. To remove the containers and network while retaining the named `wallet-data` volume, run:

```sh
docker compose down
```

The next startup reuses accounts, balances and idempotency records. Compose initializes `wallet` and `wallet_test` when it creates a fresh database volume.

## Develop with Node on the host

Use Node.js 22.9 or newer. With the full stack stopped, start just the database from the repository root (`wsl docker compose up -d postgres` from PowerShell when Docker runs in WSL).

```sh
docker compose up -d postgres
```

Once PostgreSQL is healthy, run these commands on the host:

```powershell
npm ci
npm run migrate
npm start
```

Use `npm run dev` instead of `npm start` for Nodemon. The host process reads `PORT` from the environment and defaults to 3000.

## Try the demo

The application uses test money and has no authentication. Anyone with access to the server and an account ID can use that account.

1. Enter a name under **Create account**. Copy the new account ID, then create a second account and keep its ID too.
2. Paste the first ID into **Balance lookup** and check its initial ₹0.00 balance.
3. Under **Deposit**, enter the first ID and `10.50`. The confirmed balance should be ₹10.50.
4. Under **Transfer**, use the first ID as the source, the second as the destination, and enter `3.00`. The confirmation shows both refreshed balances, ₹7.50 and ₹3.00.

If a payment response is lost, check the balance before starting another payment. Submitting the same payment details in the same browser tab reuses its pending idempotency key, including after a reload. Use localhost or HTTPS for browser-generated request keys.

## Integration tests

With PostgreSQL running, the host dependencies installed (`npm ci`), and `TEST_DATABASE_URL` pointing to `wallet_test`, run:

```powershell
npm test
```

The suite uses Supertest and real PostgreSQL transactions. It checks the connected database is named `wallet_test` before applying the schema. Each test creates fresh accounts. Test rows accumulate across runs. With an existing PostgreSQL installation, create separate development and test databases, set both URLs in `.env`, and skip the Compose command.

## GitHub Actions and optional Render deployment

**Wallet CI** runs on pushes to `main` and pull requests targeting `main`. Each run starts a temporary PostgreSQL 17 service with test-only credentials. After the health check passes, CI uses Node.js 22, installs the locked dependencies with `npm ci`, creates `wallet_test` with `sql/init-test-db.sql`, and runs `npm test`. The suite verifies the database name and applies the existing migrations.

To enable deployment for a Git-backed Render service linked to this repository:

1. In the Render service's **Settings → Deploy**, copy the **Deploy Hook** URL. Set **Auto-Deploy** to **Off** if this workflow should control when the service deploys.
2. In the GitHub repository, open **Settings → Secrets and variables → Actions → New repository secret**. Name it `RENDER_DEPLOY_HOOK_URL` and paste the URL as its value.
3. After tests pass on a push to `main`, the workflow sends Render a POST request for that tested commit. Pull requests run tests only. Leaving the secret unset skips the hook step.

To inspect a run, open the repository's **Actions → Wallet CI**, select the commit, and open the job logs. A failed HTTP request marks the deployment job as failed. A successful hook step means Render accepted the request. Check the service's **Events** in Render for the deployment outcome. [Render deploy hook documentation](https://render.com/docs/deploy-hooks)
