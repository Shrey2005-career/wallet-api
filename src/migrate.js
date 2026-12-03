const { readFile } = require('node:fs/promises');
const path = require('node:path');
const { pool, transaction } = require('./db');

async function migrate() {
  const files = ['001_accounts.sql', '002_idempotency.sql'];
  const migrations = await Promise.all(files.map(file => readFile(path.join(__dirname, '../sql', file), 'utf8')));
  await transaction(async client => {
    for (const sql of migrations) await client.query(sql);
  });
}

if (require.main === module) {
  migrate().then(() => console.log('Wallet schema ready.')).catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  }).finally(() => pool.end());
}

module.exports = { migrate };
