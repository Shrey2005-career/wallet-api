'use strict';

const messages = new Map(Object.entries({
  INVALID_REQUEST: 'Check the account details and amount, then try again.',
  ACCOUNT_NOT_FOUND: 'Account not found. Check the account ID.',
  INSUFFICIENT_FUNDS: 'The source account has insufficient funds for this transfer.',
  BALANCE_LIMIT_EXCEEDED: 'This amount would put the receiving account above its balance limit.',
  IDEMPOTENCY_KEY_REUSED: 'This request key belongs to another operation. Check the balances before submitting again.'
}));

function paise(text) {
  if (!/^\d+(\.\d{1,2})?$/.test(text)) throw Error('Enter a positive rupee amount with up to two decimal places.');
  const [whole, fraction = ''] = text.split('.');
  const value = Number(whole + fraction.padEnd(2, '0'));
  if (!Number.isSafeInteger(value) || value <= 0) throw Error('Enter an amount between ₹0.01 and ₹9,00,71,99,25,47,409.91.');
  return value;
}

function rupees(paiseValue) {
  const value = BigInt(paiseValue);
  return '₹' + (value / 100n).toLocaleString('en-IN') + '.' + String(value % 100n).padStart(2, '0');
}

function id(text) {
  const value = text.trim().toLowerCase();
  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(value)) throw Error('Enter a valid account UUID.');
  return value;
}

async function api(path, body, keyed = false) {
  const headers = {};
  // Keep uncertain writes across reloads in this tab, indexed by their validated payload.
  const slot = 'wallet-demo:' + JSON.stringify([path, body]);
  if (keyed) {
    try {
      headers['Idempotency-Key'] = sessionStorage.getItem(slot) || crypto.randomUUID();
      sessionStorage.setItem(slot, headers['Idempotency-Key']);
    } catch {
      throw Error('Use HTTPS or localhost and enable tab storage to submit this payment.');
    }
  }
  if (body) headers['Content-Type'] = 'application/json';
  let response, data;
  try {
    response = await fetch(path, { method: body ? 'POST' : 'GET', headers, body: JSON.stringify(body) });
    if (response.status !== 204) data = await response.json();
    if (!response.ok && !messages.has(data?.error?.code)) throw Error();
  } catch {
    if (keyed) throw Error('The payment outcome is uncertain. Refresh the balance before starting another operation. Submitting the same details in this tab reuses the original key.');
    if (body) throw Error('Account creation could not be confirmed. The account may have been created.');
    throw Error('Could not read the balance. Check the connection and try again.');
  }
  if (keyed) sessionStorage.removeItem(slot);
  if (!response.ok) throw Error(messages.get(data.error.code));
  return data;
}

const readBalance = account => api('/accounts/' + account + '/balance');
const created = document.querySelector('#created');

function bind(formId, pending, action) {
  const form = document.getElementById(formId);
  const result = form.parentElement.querySelector('.result');
  const button = form.querySelector('button');
  const label = button.textContent;
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (button.disabled) return;
    const fields = Object.fromEntries(new FormData(form));
    for (const control of form.elements) control.disabled = true;
    button.textContent = pending;
    result.classList.remove('error');
    result.textContent = '';
    try {
      result.textContent = await action(fields);
    } catch (error) {
      result.classList.add('error');
      result.textContent = error.message;
    } finally {
      button.textContent = label;
      for (const control of form.elements) control.disabled = false;
    }
  });
}

bind('create', 'Creating…', async ({ name }) => {
  created.hidden = true;
  if (!name.trim()) throw Error('Enter an account holder name.');
  const account = await api('/accounts', { name: name.trim() });
  created.querySelector('code').textContent = account.id;
  created.querySelector('button').textContent = 'Copy ID';
  created.hidden = false;
  return 'Account created for ' + name.trim() + '. Initial balance ' + rupees(account.balancePaise) + '.';
});

document.querySelector('#copy').addEventListener('click', async event => {
  const button = event.currentTarget;
  try {
    await navigator.clipboard.writeText(created.querySelector('code').textContent);
    button.textContent = 'Copied';
  } catch {
    button.textContent = 'Select the ID to copy manually';
  }
});

bind('lookup', 'Checking…', async ({ account }) => {
  const result = await readBalance(id(account));
  return 'Balance ' + rupees(result.balancePaise);
});

bind('deposit', 'Depositing…', async ({ account, amount }) => {
  const result = await api('/accounts/' + id(account) + '/deposits', { amountPaise: paise(amount) }, true);
  return 'Deposit confirmed. Balance after deposit ' + rupees(result.balancePaise);
});

bind('transfer', 'Transferring…', async ({ source, destination, amount }) => {
  const fromAccountId = id(source);
  const toAccountId = id(destination);
  if (fromAccountId === toAccountId) throw Error('Choose two different accounts.');
  const amountPaise = paise(amount);
  await api('/transfers', { fromAccountId, toAccountId, amountPaise }, true);
  const balances = await Promise.allSettled([readBalance(fromAccountId), readBalance(toAccountId)]);
  const lines = balances.map((result, i) => {
    const label = i === 0 ? 'Source balance' : 'Destination balance';
    return result.status === 'fulfilled' ? label + ' ' + rupees(result.value.balancePaise) : label + ' unavailable. Check it in Balance lookup.';
  });
  return ['Transfer of ' + rupees(amountPaise) + ' confirmed.', ...lines].join('\n');
});
