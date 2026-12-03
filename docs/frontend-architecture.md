# Future frontend architecture

A future wallet screen can use four operations from [the shared API contract](shared-contracts.md). The initial backend can be tested independently with Supertest or curl.

| Proposed module | Responsibility |
| --- | --- |
| `api/wallet.js` | Own the API base URL, JSON serialization, HTTP status handling and error codes. Expose createAccount, getBalance, deposit and transfer. Handle the empty 204 response. |
| `wallet/WalletScreen` | Keep the selected account ID and last confirmed balance. Coordinate refreshes after writes. |
| `wallet/DepositForm`, `wallet/TransferForm` | Collect amounts and destination IDs, validate input, and show pending or failed submissions. |
| `wallet/money.js` | Convert decimal input to integer paise and format balances in rupees. |

## Screen behavior

1. Collect a nonblank name to create an account, or accept an existing account ID (the wallet UUID). Show the ID so it can be copied into a transfer form. The API has no account-list endpoint.
2. Accept an amount such as `10.50`. Split the decimal text into whole and fractional parts, pad the fraction to two digits, and validate the resulting integer paise (₹10.50 becomes 1050 paise). Reject excess precision and values outside the contract.
3. Disable the submit action while a write is pending. On a successful deposit, format the returned `balancePaise` in rupees. After a transfer, fetch the source balance again and refresh the destination if it is visible.
4. Show insufficient funds beside the transfer amount. On a connection failure during a write, tell the user the outcome is unknown and offer a balance refresh. Automatic retries could duplicate a completed write.

Keep state local to the wallet screen. When the user switches accounts, discard late balance responses for the previously selected account.
