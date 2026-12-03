const express = require('express');
const path = require('node:path');
const routes = require('./routes');
const { ApiError, invalid } = require('./errors');

// JSON.parse can round a fractional token to a safe integer near the upper limit.
function checkMoneyToken(key, value, context) {
  if (key === 'amountPaise' && Number.isSafeInteger(value) && value > 0) {
    const [mantissa, exponent = '0'] = context.source.toLowerCase().split('e');
    const fractionLength = (mantissa.split('.')[1] || '').length;
    const decimalPlaces = fractionLength - Number(exponent);
    if (decimalPlaces > 0 && /[1-9]/.test(mantissa.replace('.', '').slice(-decimalPlaces))) {
      throw new SyntaxError('Provide a whole number of paise.');
    }
  }
  return value;
}

const app = express();
app.use(express.json({ reviver: checkMoneyToken }));
app.use(routes);
app.use(express.static(path.join(__dirname, '../public')));
app.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  if (!(error instanceof ApiError) && error.status >= 400 && error.status < 500) {
    error = invalid('Provide a valid URL and JSON request.');
  }
  if (!(error instanceof ApiError)) {
    console.error(error);
    error = new ApiError(500, 'INTERNAL_ERROR', 'An unexpected error occurred.');
  }
  res.status(error.status).json(error.responseBody());
});

module.exports = app;
