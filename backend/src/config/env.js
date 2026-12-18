const path = require('path');
require('dotenv').config({ path: process.env.ENV_FILE || path.resolve(process.cwd(), '.env') });

const bool = (v, d = false) => (v === undefined || v === '' ? d : ['1', 'true', 'yes', 'on'].includes(String(v).toLowerCase()));
const int = (v, d) => (v === undefined || v === '' || Number.isNaN(Number(v)) ? d : Number(v));
const list = (v) => String(v || '').split(',').map((s) => s.trim()).filter(Boolean);

const nodeEnv = process.env.NODE_ENV || 'development';
const isProd = nodeEnv === 'production';

const env = {
  nodeEnv,
  isProd,
  port: int(process.env.PORT, 3000),
  baseUrl: (process.env.BASE_URL || 'http://localhost').replace(/\/$/, ''),
  appName: process.env.APP_NAME || 'Shortyy',
  logLevel: process.env.LOG_LEVEL || 'info',
  trustProxy: bool(process.env.TRUST_PROXY, true),
  corsOrigins: list(process.env.CORS_ORIGINS), // empty = allow any origin

  databaseUrl: process.env.DATABASE_URL,
  pgSsl: process.env.PGSSL, // 'true' | 'false' | undefined (auto)
  pgPoolMax: int(process.env.PG_POOL_MAX, 20),
  pgConnectTimeoutMs: int(process.env.PG_CONNECT_TIMEOUT_MS, 20000), // Neon may need several seconds to wake a suspended compute
  pgStatementTimeoutMs: int(process.env.PG_STATEMENT_TIMEOUT_MS, 0), // 0 = off. Unsupported by some poolers (PgBouncer) as a startup parameter

  redisUrl: process.env.REDIS_URL,
  redisTls: bool(process.env.REDIS_TLS, false),

  // Short code generation
  codeLength: int(process.env.CODE_LENGTH, 7),
  maxUrlLength: int(process.env.MAX_URL_LENGTH, 2048),
  blockedDomains: list(process.env.BLOCKED_DOMAINS).map((d) => d.toLowerCase()),
  defaultRedirectType: int(process.env.DEFAULT_REDIRECT_TYPE, 302),

  // Cache
  cacheTtlSeconds: int(process.env.CACHE_TTL_SECONDS, 3600),
  negativeCacheTtlSeconds: int(process.env.NEGATIVE_CACHE_TTL_SECONDS, 60),
  l1Enabled: bool(process.env.L1_CACHE_ENABLED, true),
  l1TtlMs: int(process.env.L1_CACHE_TTL_MS, 5000),
  l1MaxEntries: int(process.env.L1_CACHE_MAX_ENTRIES, 50000),
  cacheOpTimeoutMs: int(process.env.CACHE_OP_TIMEOUT_MS, 800), // max wait for a cache lookup before falling back to Postgres
  redisCommandTimeoutMs: int(process.env.REDIS_COMMAND_TIMEOUT_MS, 2500),

  // Rate limits (per client IP, per window)
  rateLimitWindowMs: int(process.env.RATE_LIMIT_WINDOW_MS, 60000),
  rateLimitCreate: int(process.env.RATE_LIMIT_CREATE, 30),
  rateLimitApi: int(process.env.RATE_LIMIT_API, 120),
  rateLimitRedirect: int(process.env.RATE_LIMIT_REDIRECT, 600),

  // Analytics pipeline
  analyticsEnabled: bool(process.env.ANALYTICS_ENABLED, true),
  embeddedWorker: bool(process.env.EMBEDDED_WORKER, true), // run the worker inside the API process
  queueName: process.env.QUEUE_NAME || 'click-analytics',
  workerConcurrency: int(process.env.WORKER_CONCURRENCY, 200),
  batchSize: int(process.env.ANALYTICS_BATCH_SIZE, 200),
  batchFlushMs: int(process.env.ANALYTICS_BATCH_FLUSH_MS, 500),
  maxQueueBacklog: int(process.env.MAX_QUEUE_BACKLOG, 200000), // shed analytics beyond this
  retentionDays: int(process.env.CLICK_RETENTION_DAYS, 90),
  ipHashSalt: process.env.IP_HASH_SALT || 'change-me-in-production',

  metricsToken: process.env.METRICS_TOKEN || ''
};

module.exports = env;
