const { before, after, test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const request = require('supertest');

const testUrl = process.env.TEST_DATABASE_URL;
if (!testUrl || new URL(testUrl).pathname !== '/wallet_test') {
  throw new Error('Set TEST_DATABASE_URL to the dedicated wallet_test database.');
}
if (process.env.DATABASE_URL && new URL(process.env.DATABASE_URL).pathname === '/wallet_test') {
  throw new Error('Use separate databases for DATABASE_URL and TEST_DATABASE_URL.');
}
process.env.DATABASE_URL = testUrl;
const { pool } = require('../src/db');
const { migrate } = require('../src/migrate');
const api = request(require('../src/app'));

before(async () => {
  const result = await pool.query('SELECT current_database() AS name');
  assert.equal(result.rows[0].name, 'wallet_test');
  await migrate();
});
after(() => pool.end());

async function account(name = 'Asha') {
  const { body } = await api.post('/accounts').send({ name }).expect(201);
  assert.match(body.id, /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
  assert.deepEqual(body, { id: body.id, balancePaise: 0 });
  return body.id;
}

function balance(id, balancePaise) {
  return api.get(`/accounts/${id}/balance`).expect(200, { id, balancePaise });
}

function deposit(id, amountPaise) {
  return api.post(`/accounts/${id}/deposits`).send({ amountPaise });
}

function transfer(fromAccountId, toAccountId, amountPaise) {
  return api.post('/transfers').send({ fromAccountId, toAccountId, amountPaise });
}

async function rejected(req, status, code) {
  const { body } = await req.expect(status);
  assert.equal(body.error.code, code);
  assert.equal(typeof body.error.message, 'string');
  assert.ok(body.error.message.length);
}

test('new account starts at zero and each deposit adds to the existing balance', async () => {
  const id = await account();
  await balance(id, 0);
  await deposit(id, 1000).expect(200, { id, balancePaise: 1000 });
  await deposit(id, 50).expect(200, { id, balancePaise: 1050 });
  await balance(id, 1050);
});

test('invalid names and malformed JSON are rejected', async () => {
  for (const name of ['', ' \t\n', null, 42, undefined]) {
    await rejected(api.post('/accounts').send({ name }), 400, 'INVALID_REQUEST');
  }
  await rejected(api.post('/accounts').type('json').send('{"name":'), 400, 'INVALID_REQUEST');
});

test('invalid amounts are rejected before money moves', async () => {
  const a = await account();
  const b = await account();
  for (const amount of [0, -1, 0.5, Number.MAX_SAFE_INTEGER + 1, '100', null, undefined]) {
    await rejected(deposit(a, amount), 400, 'INVALID_REQUEST');
    await rejected(transfer(a, b, amount), 400, 'INVALID_REQUEST');
  }
  await rejected(api.post(`/accounts/${a}/deposits`).type('json')
    .send('{"amountPaise":9007199254740990.9}'), 400, 'INVALID_REQUEST');
  await balance(a, 0);
  await balance(b, 0);
});

test('deposit accepts the maximum balance and rejects another paise', async () => {
  const id = await account();
  await deposit(id, Number.MAX_SAFE_INTEGER).expect(200, { id, balancePaise: Number.MAX_SAFE_INTEGER });
  await rejected(deposit(id, 1), 409, 'BALANCE_LIMIT_EXCEEDED');
  await balance(id, Number.MAX_SAFE_INTEGER);
});

test('transferring 300 from 1000 commits both balances', async () => {
  const a = await account();
  const b = await account();
  await deposit(a, 1000).expect(200);
  await transfer(a, b, 300).expect(204, '');
  await balance(a, 700);
  await balance(b, 300);
});

test('transferring 101 from 100 refuses the debit and preserves both balances', async () => {
  const a = await account();
  const b = await account();
  await deposit(a, 100).expect(200);
  await rejected(transfer(a, b, 101), 409, 'INSUFFICIENT_FUNDS');
  await balance(a, 100);
  await balance(b, 0);
});

test('concurrent transfers conserve money and cannot overdraw the source', async () => {
  const source = await account();
  const recipients = [await account(), await account()];
  await deposit(source, 100).expect(200);

  const outcomes = await Promise.allSettled(recipients.map(id => transfer(source, id, 80)));
  const responses = outcomes.map(outcome => {
    if (outcome.status === 'rejected') throw outcome.reason;
    return outcome.value;
  });
  assert.deepEqual(responses.map(response => response.status).sort(), [204, 409]);
  assert.equal(responses.find(response => response.status === 409).body.error.code, 'INSUFFICIENT_FUNDS');

  const ids = [source, ...recipients];
  const reads = await Promise.all(ids.map(id => api.get(`/accounts/${id}/balance`).expect(200)));
  const [remaining, first, second] = reads.map(read => read.body.balancePaise);
  assert.equal(remaining, 20);
  assert.deepEqual([first, second], responses.map(response => response.status === 204 ? 80 : 0));
  assert.equal(remaining + first + second, 100);
});

test('destination overflow rolls back a successful debit', async () => {
  const a = await account();
  const b = await account();
  await deposit(a, 1).expect(200);
  await deposit(b, Number.MAX_SAFE_INTEGER).expect(200);
  await rejected(transfer(a, b, 1), 409, 'BALANCE_LIMIT_EXCEEDED');
  await balance(a, 1);
  await balance(b, Number.MAX_SAFE_INTEGER);
});

test('each endpoint distinguishes missing accounts from invalid IDs', async () => {
  const a = await account();
  for (const [id, status, code] of [[randomUUID(), 404, 'ACCOUNT_NOT_FOUND'], ['bad', 400, 'INVALID_REQUEST']]) {
    await rejected(api.get(`/accounts/${id}/balance`), status, code);
    await rejected(deposit(id, 1), status, code);
    await rejected(transfer(a, id, 1), status, code);
    await rejected(transfer(id, a, 1), status, code);
  }
  await balance(a, 0);
});

test('self-transfer is invalid even when UUID case differs', async () => {
  const id = await account();
  await rejected(transfer(id, id.toUpperCase(), 1), 400, 'INVALID_REQUEST');
  await balance(id, 0);
});

test('idempotency: duplicate deposit replays the original balance', async () => {
  const id = await account();
  const key = randomUUID();
  const original = await deposit(id, 500).set('Idempotency-Key', key).expect(200);
  const replay = () => deposit(id.toUpperCase(), 500).set('Idempotency-Key', key).expect(200, original.body);
  await replay();
  await balance(id, 500);
  await deposit(id, 200).set('Idempotency-Key', randomUUID()).expect(200);
  await replay();
  await balance(id, 700);
});

test('idempotency: duplicate transfer replays an empty 204', async () => {
  const a = await account();
  const b = await account();
  const key = randomUUID();
  await deposit(a, 1000).expect(200);
  await transfer(a, b, 300).set('Idempotency-Key', key).expect(204, '');
  await api.post('/transfers').set('Idempotency-Key', key)
    .send({ amountPaise: 300, toAccountId: b, fromAccountId: a }).expect(204, '');
  await balance(a, 700);
  await balance(b, 300);
});

test('idempotency: concurrent duplicate deposits move money once', async () => {
  const id = await account();
  const key = randomUUID();
  const send = () => deposit(id, 500).set('Idempotency-Key', key).expect(200, { id, balancePaise: 500 });
  await Promise.all([send(), send()]);
  await balance(id, 500);
});

test('idempotency: changing amount, account or operation conflicts with the original key', async () => {
  const a = await account();
  const b = await account();
  const key = randomUUID();
  const first = await deposit(a, 500).set('Idempotency-Key', key).expect(200);
  for (const req of [deposit(a, 700), deposit(b, 500), transfer(a, b, 500)]) {
    await rejected(req.set('Idempotency-Key', key), 409, 'IDEMPOTENCY_KEY_REUSED');
  }
  await deposit(a, 500).set('Idempotency-Key', key).expect(200, first.body);
  await balance(a, 500);
  await balance(b, 0);
});

test('idempotency: insufficient funds is replayed after funding', async () => {
  const a = await account();
  const b = await account();
  const key = randomUUID();
  const send = () => transfer(a, b, 100).set('Idempotency-Key', key);
  const first = await send().expect(409);
  assert.equal(first.body.error.code, 'INSUFFICIENT_FUNDS');
  await deposit(a, 200).expect(200);
  await send().expect(409, first.body);
  await balance(a, 200);
  await balance(b, 0);
});

test('idempotency: destination overflow undoes the debit and persists the rejection', async () => {
  const a = await account();
  const b = await account();
  const key = randomUUID();
  await deposit(a, 1).expect(200);
  await deposit(b, Number.MAX_SAFE_INTEGER).expect(200);
  const send = () => transfer(a, b, 1).set('Idempotency-Key', key);
  const first = await send().expect(409);
  assert.equal(first.body.error.code, 'BALANCE_LIMIT_EXCEEDED');
  await balance(a, 1);
  await balance(b, Number.MAX_SAFE_INTEGER);
  await transfer(b, a, 1).expect(204);
  await send().expect(409, first.body);
  await balance(a, 2);
  await balance(b, Number.MAX_SAFE_INTEGER - 1);
});

test('idempotency: missing accounts consume the key', async () => {
  const key = randomUUID();
  const id = randomUUID();
  const first = await deposit(id, 1).set('Idempotency-Key', key).expect(404);
  assert.equal(first.body.error.code, 'ACCOUNT_NOT_FOUND');
  await deposit(id, 1).set('Idempotency-Key', key).expect(404, first.body);
  await rejected(deposit(id, 2).set('Idempotency-Key', key), 409, 'IDEMPOTENCY_KEY_REUSED');
});

test('idempotency: invalid keys and invalid payloads are rejected before claiming', async () => {
  const id = await account();
  const key = randomUUID().padEnd(255, 'x');
  for (const invalidKey of ['', key + 'x']) {
    await rejected(deposit(id, 1).set('Idempotency-Key', invalidKey), 400, 'INVALID_REQUEST');
  }
  await rejected(deposit(id, 0).set('Idempotency-Key', key), 400, 'INVALID_REQUEST');
  await deposit(id, 1).set('Idempotency-Key', key).expect(200, { id, balancePaise: 1 });
});

test('idempotency: unexpected database failure rolls back the balance and key', async () => {
  const { runWrite } = require('../src/idempotency');
  const wallet = require('../src/wallet');
  const id = await account();
  const key = randomUUID();
  await assert.rejects(runWrite(key, ['deposit', id, 1], async client => {
    await wallet.deposit(id, 1, client);
    await client.query('SELECT 1 / 0');
  }), { code: '22012' });
  await balance(id, 0);
  assert.equal((await pool.query('SELECT key FROM idempotency_records WHERE key = $1', [key])).rowCount, 0);
  await deposit(id, 1).set('Idempotency-Key', key).expect(200, { id, balancePaise: 1 });
});
