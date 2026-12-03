const express = require('express');
const wallet = require('./wallet');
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

routes.post('/accounts', async (req, res) => {
  const name = req.body?.name;
  if (typeof name !== 'string' || !name.trim() || name.includes('\0')) throw invalid('Provide a nonblank name.');
  res.status(201).json(balanceResponse(await wallet.createAccount(name.trim())));
});

routes.get('/accounts/:id/balance', async (req, res) => {
  res.json(balanceResponse(await wallet.readBalance(accountId(req.params.id))));
});

routes.post('/accounts/:id/deposits', async (req, res) => {
  const updated = await wallet.deposit(accountId(req.params.id), amount(req.body?.amountPaise));
  res.json(balanceResponse(updated));
});

routes.post('/transfers', async (req, res) => {
  const from = accountId(req.body?.fromAccountId);
  const to = accountId(req.body?.toAccountId);
  if (from === to) throw invalid('Choose two distinct accounts.');
  await wallet.transfer(from, to, amount(req.body?.amountPaise));
  res.status(204).end();
});

module.exports = routes;
