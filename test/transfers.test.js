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
