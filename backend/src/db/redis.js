const IORedis = require('ioredis');
const env = require('../config/env');

if (!env.redisUrl) {
  throw new Error('REDIS_URL is not defined');
}

function baseOptions() {
  const opts = {};
  // rediss:// enables TLS automatically (Upstash). REDIS_TLS=true forces it for redis:// URLs.
  if (env.redisTls && !env.redisUrl.startsWith('rediss://')) opts.tls = {};
  return opts;
}

function attachLogs(client, name) {
  client.on('error', (err) => console.error(`[redis:${name}] ${err.message}`));
  return client;
}

// Cache / rate-limit / health connection. Fails fast: a slow or dead Redis must never hang a redirect.
const redis = attachLogs(
  new IORedis(env.redisUrl, {
    ...baseOptions(),
    maxRetriesPerRequest: 1,
    commandTimeout: env.redisCommandTimeoutMs,
    connectTimeout: 10000,
    enableReadyCheck: false,
    retryStrategy: (times) => Math.min(times * 200, 2000)
  }),
  'cache'
);

// BullMQ requires maxRetriesPerRequest = null. Each Queue/Worker gets its own connection.
function createBullConnection(name = 'bull', extra = {}) {
  return attachLogs(
    new IORedis(env.redisUrl, {
      ...baseOptions(),
      maxRetriesPerRequest: null,
      enableReadyCheck: false,
      connectTimeout: 10000,
      ...extra,
      retryStrategy: (times) => Math.min(times * 200, 3000)
    }),
    name
  );
}

/** Safe-to-log description of the Redis target (no credentials). */
function describeTarget() {
  try {
    const u = new URL(env.redisUrl);
    const tls = u.protocol === 'rediss:' || env.redisTls;
    return `${u.protocol}//${u.hostname}:${u.port || 6379} tls=${tls}` +
      (!tls && !/^(localhost|127\.0\.0\.1|redis)$/.test(u.hostname) ? '  <-- remote host without TLS: managed Redis (Upstash) needs rediss://' : '');
  } catch {
    return 'unparseable REDIS_URL';
  }
}

module.exports = { redis, createBullConnection, describeTarget };
