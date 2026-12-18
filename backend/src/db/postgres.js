const { Pool } = require('pg');
const env = require('../config/env');

if (!env.databaseUrl) {
  throw new Error('DATABASE_URL is not defined');
}

function sslConfig() {
  if (env.pgSsl === 'false' || /sslmode=disable/i.test(env.databaseUrl)) return false;
  if (env.pgSsl === 'true') return { rejectUnauthorized: false };
  // auto: Neon/managed Postgres needs TLS, local docker Postgres does not
  const local = /@(localhost|127\.0\.0\.1|postgres)(:|\/)/.test(env.databaseUrl);
  return local ? false : { rejectUnauthorized: false };
}

const pool = new Pool({
  connectionString: env.databaseUrl,
  ssl: sslConfig(),
  max: env.pgPoolMax,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 5000,
  statement_timeout: 15000,
  keepAlive: true
});

pool.on('error', (err) => {
  console.error('Unexpected PostgreSQL pool error', err.message);
});

module.exports = pool;
