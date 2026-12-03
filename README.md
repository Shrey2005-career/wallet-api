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

Open [Wallet Demo](http://localhost:3000/) after starting the server. Express serves the frontend and API on the same port. Set `PORT` to override the default of 3000. Use `npm run dev` to start it with Nodemon. To stop the database while keeping its data, run `wsl docker compose stop`.

## Try the demo

The application uses test money and has no authentication. Anyone with access to the server and an account ID can use that account.

1. Enter a name under **Create account**. Copy the new account ID, then create a second account and keep its ID too.
2. Paste the first ID into **Balance lookup** and check its initial ₹0.00 balance.
3. Under **Deposit**, enter the first ID and `10.50`. The confirmed balance should be ₹10.50.
4. Under **Transfer**, use the first ID as the source, the second as the destination, and enter `3.00`. The confirmation shows both refreshed balances, ₹7.50 and ₹3.00.

If a payment response is lost, check the balance before starting another payment. Submitting the same payment details in the same browser tab reuses its pending idempotency key, including after a reload. Use localhost or HTTPS for browser-generated request keys.

## Integration tests

```powershell
npm test
```

The suite uses Supertest and real PostgreSQL transactions. It checks the connected database is named `wallet_test` before applying the schema. Each test creates fresh accounts. Test rows accumulate across runs. With an existing PostgreSQL installation, create separate development and test databases, set both URLs in `.env`, and skip the Compose command.
