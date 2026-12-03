const { randomUUID } = require('node:crypto');
const { pool, transaction } = require('./db');
const { missing, limit, insufficient } = require('./errors');

const creditSql = `
  UPDATE wallets SET balance_paise = balance_paise + $1::bigint, updated_at = now()
  WHERE id = $2 AND balance_paise <= 9007199254740991 - $1::bigint
  RETURNING id, balance_paise`;

async function createAccount(name) {
  return transaction(async client => {
    const userId = randomUUID();
    await client.query('INSERT INTO users (id, name) VALUES ($1, $2)', [userId, name]);
    const result = await client.query(
      'INSERT INTO wallets (id, user_id) VALUES ($1, $2) RETURNING id, balance_paise',
      [randomUUID(), userId]
    );
    return result.rows[0];
  });
}

async function readBalance(id, db = pool) {
  const result = await db.query('SELECT id, balance_paise FROM wallets WHERE id = $1', [id]);
  if (!result.rowCount) throw missing();
  return result.rows[0];
}

async function deposit(id, amount, db = pool) {
  const result = await db.query(creditSql, [amount, id]);
  if (result.rowCount) return result.rows[0];
  await readBalance(id, db); // Throws ACCOUNT_NOT_FOUND if the wallet is missing.
  throw limit();
}

async function transfer(from, to, amount, connection) {
  async function move(client) {
    const locked = await client.query(
      'SELECT id FROM wallets WHERE id IN ($1, $2) ORDER BY id FOR UPDATE', [from, to]
    );
    if (locked.rowCount !== 2) throw missing();
    const debit = await client.query(`
      UPDATE wallets SET balance_paise = balance_paise - $1::bigint, updated_at = now()
      WHERE id = $2 AND balance_paise >= $1::bigint`, [amount, from]);
    if (!debit.rowCount) throw insufficient();
    const credit = await client.query(creditSql, [amount, to]);
    if (!credit.rowCount) throw limit();
  }
  return connection ? move(connection) : transaction(move);
}

module.exports = { createAccount, readBalance, deposit, transfer };
