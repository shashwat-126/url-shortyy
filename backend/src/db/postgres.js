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

const poolConfig = {
  connectionString: env.databaseUrl,
  ssl: sslConfig(),
  max: env.pgPoolMax,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: env.pgConnectTimeoutMs,
  keepAlive: true
};
// statement_timeout is sent as a startup parameter, which poolers such as Neon's PgBouncer reject.
// Only enable it (PG_STATEMENT_TIMEOUT_MS) when connecting to Postgres directly.
if (env.pgStatementTimeoutMs > 0) poolConfig.statement_timeout = env.pgStatementTimeoutMs;

const pool = new Pool(poolConfig);

pool.on('error', (err) => {
  console.error('Unexpected PostgreSQL pool error', err.message);
});

/** Safe-to-log description of where we are connecting (no credentials). */
function describeTarget() {
  try {
    const u = new URL(env.databaseUrl);
    return `${u.hostname}:${u.port || 5432}/${u.pathname.slice(1)} ssl=${Boolean(poolConfig.ssl)}`;
  } catch {
    return 'unparseable DATABASE_URL';
  }
}

module.exports = pool;
module.exports.describeTarget = describeTarget;
