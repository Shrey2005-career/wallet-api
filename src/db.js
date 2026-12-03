const { Pool } = require('pg');

if (!process.env.DATABASE_URL) throw new Error('Set DATABASE_URL before starting.');
const pool = new Pool({ connectionString: process.env.DATABASE_URL });

async function transaction(work) {
  const client = await pool.connect();
  let discard;
  try {
    await client.query('BEGIN');
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch (rollbackError) {
      discard = rollbackError;
      throw new AggregateError([error, rollbackError], 'Transaction rollback failed');
    }
    throw error;
  } finally {
    client.release(discard);
  }
}

module.exports = { pool, transaction };
