const { readFile } = require('node:fs/promises');
const path = require('node:path');
const { pool, transaction } = require('./db');

async function migrate() {
  const sql = await readFile(path.join(__dirname, '../sql/001_accounts.sql'), 'utf8');
  await transaction(client => client.query(sql));
}

if (require.main === module) {
  migrate().then(() => console.log('Wallet schema ready.')).catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  }).finally(() => pool.end());
}

module.exports = { migrate };
