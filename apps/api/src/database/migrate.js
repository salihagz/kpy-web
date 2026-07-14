'use strict';

require('dotenv').config();

const { runMigrations } = require('./migration-runner');

runMigrations().catch((err) => {
  console.error('[migrate] Fatal error:', err.message);
  process.exit(1);
});
