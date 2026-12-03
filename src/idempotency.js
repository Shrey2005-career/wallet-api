const { createHash } = require('node:crypto');
const { transaction } = require('./db');
const { ApiError } = require('./errors');

const businessRejections = new Set(['ACCOUNT_NOT_FOUND', 'INSUFFICIENT_FUNDS', 'BALANCE_LIMIT_EXCEEDED']);

async function runWrite(key, operation, work) {
  if (key === undefined) return work();
  const fingerprint = createHash('sha256').update(JSON.stringify(operation)).digest('hex');

  return transaction(async client => {
    const claim = await client.query(
      'INSERT INTO idempotency_records (key, fingerprint) VALUES ($1, $2) ON CONFLICT (key) DO NOTHING RETURNING key',
      [key, fingerprint]
    );
    if (!claim.rowCount) {
      // A new statement sees the competing transaction's commit under Read Committed.
      const { rows: [record] } = await client.query(
        'SELECT fingerprint, response_status, response_body FROM idempotency_records WHERE key = $1', [key]
      );
      if (record.fingerprint !== fingerprint) {
        throw new ApiError(409, 'IDEMPOTENCY_KEY_REUSED', 'This key was used for a different request.');
      }
      return { status: record.response_status, body: record.response_body };
    }

    await client.query('SAVEPOINT wallet_operation');
    let response;
    try {
      response = await work(client);
    } catch (error) {
      if (!(error instanceof ApiError) || !businessRejections.has(error.code)) throw error;
      await client.query('ROLLBACK TO SAVEPOINT wallet_operation');
      response = { status: error.status, body: error.responseBody() };
    }
    await client.query(
      'UPDATE idempotency_records SET response_status = $2, response_body = $3 WHERE key = $1',
      [key, response.status, response.body]
    );
    return response;
  });
}

module.exports = { runWrite };
