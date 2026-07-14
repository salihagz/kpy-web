'use strict';

const { Pool } = require('pg');

let _pool = null;

function getPool() {
  if (!_pool) {
    _pool = new Pool({
      connectionString: process.env.DATABASE_URL,
      max: 10,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 5_000,
    });

    _pool.on('error', (err) => {
      console.error('[db] Unexpected pool error:', err.message);
    });
  }
  return _pool;
}

async function query(text, params) {
  return getPool().query(text, params);
}

async function healthCheck() {
  const res = await query('SELECT 1 AS ok');
  return res.rows.length > 0;
}

async function connect() {
  return getPool().connect();
}

async function closePool() {
  if (_pool) {
    await _pool.end();
    _pool = null;
  }
}

module.exports = { query, connect, healthCheck, closePool, getPool };
