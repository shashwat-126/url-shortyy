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
    enableReadyCheck: true,
    retryStrategy: (times) => Math.min(times * 200, 2000)
  }),
  'cache'
);

// BullMQ requires maxRetriesPerRequest = null. Each Queue/Worker gets its own connection.
function createBullConnection(name = 'bull') {
  return attachLogs(
    new IORedis(env.redisUrl, {
      ...baseOptions(),
      maxRetriesPerRequest: null,
      enableReadyCheck: false,
      retryStrategy: (times) => Math.min(times * 200, 3000)
    }),
    name
  );
}

module.exports = { redis, createBullConnection };
