'use strict';

// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, next) {
  const status = err.status || err.statusCode || 500;
  const isProd = process.env.NODE_ENV === 'production';

  console.error(`[error] ${req.method} ${req.path} — ${err.message}`);

  res.status(status).json({
    ok: false,
    error: isProd && status === 500 ? 'Internal server error' : err.message,
  });
}

module.exports = errorHandler;
