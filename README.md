# Wallet API

An Express and PostgreSQL backend for creating wallets, reading balances, making deposits, and transferring integer paise. See [the API contract](docs/shared-contracts.md) for request and response examples.

## Run locally

Use Node.js 22.9 or newer and a running Docker daemon with Compose in WSL. Run the following commands from PowerShell in the repository root. For a new checkout, create the local configuration first.

```powershell
Copy-Item .env.example .env
```

In `.env`, replace all three occurrences of `replace_with_local_password` with the same local password. Use a URL-safe password or percent-encode special characters in the two URLs. Compose creates the `wallet` and `wallet_test` databases when it initializes its volume. PostgreSQL listens on localhost port 5433.

```powershell
npm ci
wsl docker compose up
```

Keep this terminal open so WSL stays active. Once PostgreSQL is ready, run the following in a second PowerShell terminal in the repository root.

```powershell
npm run migrate
npm start
```

The API listens on port 3000 by default. Use `npm run dev` to start it with Nodemon. To stop the database while keeping its data, run `wsl docker compose stop`.

## Integration tests

```powershell
npm test
```

The suite uses Supertest and real PostgreSQL transactions. It checks the connected database is named `wallet_test` before applying the schema. Each test creates fresh accounts. Test rows accumulate across runs. With an existing PostgreSQL installation, create separate development and test databases, set both URLs in `.env`, and skip the Compose command.
