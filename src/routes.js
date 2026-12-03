const express = require('express');
const wallet = require('./wallet');
const { runWrite } = require('./idempotency');
const { invalid } = require('./errors');

const routes = express.Router();
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function accountId(value) {
  if (typeof value !== 'string' || value.length !== 36 || !uuid.test(value)) {
    throw invalid('Provide a valid account UUID.');
  }
  return value.toLowerCase();
}

function amount(value) {
  if (!Number.isSafeInteger(value) || value <= 0) throw invalid('Provide a positive safe integer in paise.');
  return value;
}

function balanceResponse(row) {
  const balance = BigInt(row.balance_paise);
  if (balance < 0n || balance > BigInt(Number.MAX_SAFE_INTEGER)) throw new RangeError('Invalid stored balance');
  return { id: row.id, balancePaise: Number(balance) };
}

function idempotencyKey(req) {
  const key = req.get('Idempotency-Key');
  if (key !== undefined && (key.length === 0 || key.length > 255)) {
    throw invalid('Idempotency-Key must contain between 1 and 255 characters.');
  }
  return key;
}

function sendWrite(res, { status, body }) {
  if (status === 204) return res.status(status).end();
  return res.status(status).json(body);
}

routes.post('/accounts', async (req, res) => {
  const name = req.body?.name;
  if (typeof name !== 'string' || !name.trim() || name.includes('\0')) throw invalid('Provide a nonblank name.');
  res.status(201).json(balanceResponse(await wallet.createAccount(name.trim())));
});

routes.get('/accounts/:id/balance', async (req, res) => {
  res.json(balanceResponse(await wallet.readBalance(accountId(req.params.id))));
});

routes.post('/accounts/:id/deposits', async (req, res) => {
  const id = accountId(req.params.id);
  const paise = amount(req.body?.amountPaise);
  const result = await runWrite(idempotencyKey(req), ['deposit', id, paise], async client => ({
    status: 200, body: balanceResponse(await wallet.deposit(id, paise, client))
  }));
  sendWrite(res, result);
});

routes.post('/transfers', async (req, res) => {
  const from = accountId(req.body?.fromAccountId);
  const to = accountId(req.body?.toAccountId);
  if (from === to) throw invalid('Choose two distinct accounts.');
  const paise = amount(req.body?.amountPaise);
  const result = await runWrite(idempotencyKey(req), ['transfer', from, to, paise], async client => {
    await wallet.transfer(from, to, paise, client);
    return { status: 204, body: null };
  });
  sendWrite(res, result);
});

module.exports = routes;
