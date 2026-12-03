class ApiError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const invalid = message => new ApiError(400, 'INVALID_REQUEST', message);
const missing = () => new ApiError(404, 'ACCOUNT_NOT_FOUND', 'Account does not exist.');
const limit = () => new ApiError(409, 'BALANCE_LIMIT_EXCEEDED', 'Credit would exceed the balance limit.');
const insufficient = () => new ApiError(409, 'INSUFFICIENT_FUNDS', 'Balance is too low for this transfer.');

module.exports = { ApiError, invalid, missing, limit, insufficient };
