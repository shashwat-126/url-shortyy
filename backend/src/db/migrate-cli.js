require('../config/env');
const pool = require('./postgres');
const { migrate } = require('./migrate');

migrate(pool)
  .then(() => pool.end())
  .catch((err) => { console.error(err); process.exit(1); });
