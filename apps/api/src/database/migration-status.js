'use strict';

require('dotenv').config();

const { getMigrationStatus } = require('./migration-runner');

getMigrationStatus()
  .then((status) => {
    console.log('\nMigration Status\n');
    if (status.length === 0) {
      console.log('  (no migration files found)');
    }
    for (const entry of status) {
      console.log(`  ${entry.name.padEnd(30)} ${entry.status}`);
    }
    console.log('');
  })
  .catch((err) => {
    console.error('[migrate:status] Error:', err.message);
    process.exit(1);
  });
