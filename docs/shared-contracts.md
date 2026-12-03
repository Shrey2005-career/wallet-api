# Wallet API contract

All monetary values are integer paise (100 paise = ₹1). Send ₹10.50 as `1050`. Each account has one user and one wallet. The account ID used in every API operation is the wallet UUID. Account creation requires a nonblank name and creates both records together. Wallet balances start at zero and must stay nonnegative. Amounts and balances are JSON integers. The maximum supported balance or amount is 9,007,199,254,740,991 (JavaScript's maximum safe integer).

| Operation | Method and path | JSON request | Success |
| --- | --- | --- | --- |
| Create account | `POST /accounts` | `{"name":"Asha"}` | 201 `{"id":"<uuid>","balancePaise":0}` |
| Read balance | `GET /accounts/:id/balance` | None | 200 `{"id":"<uuid>","balancePaise":1050}` |
| Deposit | `POST /accounts/:id/deposits` | `{"amountPaise":1050}` | 200 `{"id":"<uuid>","balancePaise":1050}` |
| Transfer | `POST /transfers` | `{"fromAccountId":"<uuid-A>","toAccountId":"<uuid-B>","amountPaise":250}` | 204, empty body |

Angle-bracketed values stand for real UUIDs. Send JSON bodies with `Content-Type: application/json`. Deposit and transfer amounts must be positive safe integers. A transfer requires distinct accounts. A successful write response means the database committed the change.

Errors use `{"error":{"code":"INSUFFICIENT_FUNDS","message":"Balance is too low for this transfer."}}`. Clients branch on the code. Message wording may change.

| Status | Code | Meaning |
| --- | --- | --- |
| 400 | `INVALID_REQUEST` | Malformed JSON, invalid ID or amount, missing required field, or transfer to the same account |
| 404 | `ACCOUNT_NOT_FOUND` | A referenced account does not exist |
| 409 | `INSUFFICIENT_FUNDS` | Source balance cannot cover the transfer |
| 409 | `BALANCE_LIMIT_EXCEEDED` | Credit would exceed the supported balance |
| 500 | `INTERNAL_ERROR` | Unexpected server failure |

Core writes have no idempotency guarantee. Submitting the same deposit or transfer twice can move money twice.
