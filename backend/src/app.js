const Fastify = require('fastify');
const { LogController } = Fastify;
const helmet = require('@fastify/helmet');
const cors = require('@fastify/cors');
const rateLimit = require('@fastify/rate-limit');
const env = require('./config/env');
const pool = require('./db/postgres');
const { redis } = require('./db/redis');
const metrics = require('./lib/metrics');
const { apiRoutes, redirectRoutes } = require('./modules/url/url.routes');

const withTimeout = (p, ms, name) =>
  Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error(`${name} timed out`)), ms))]);

async function buildApp() {
  const app = Fastify({
    logger: {
      level: env.logLevel,
      transport: !env.isProd ? { target: 'pino-pretty', options: { translateTime: 'SYS:standard' } } : undefined,
      redact: ['req.headers["x-manage-token"]', 'req.headers.authorization']
    },
    trustProxy: env.trustProxy,        // real client IP behind NGINX / Render / Cloudflare
    bodyLimit: 16 * 1024,
    keepAliveTimeout: 65000,           // longer than common load-balancer idle timeouts (60s)
    connectionTimeout: 30000,
    requestTimeout: 30000,
    // per-request log lines at 10k+ rps are costly; in production use /metrics instead
    ...(LogController
      ? { logController: new LogController({ disableRequestLogging: env.isProd }) }
      : { disableRequestLogging: env.isProd })
  });

  // API images (QR codes) are embedded by the frontend on another origin.
  await app.register(helmet, { global: true, crossOriginResourcePolicy: { policy: 'cross-origin' } });
  await app.register(cors, {
    origin: env.corsOrigins.length ? env.corsOrigins : true,
    methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS', 'HEAD'],
    allowedHeaders: ['Content-Type', 'X-Manage-Token'],
    exposedHeaders: ['Content-Disposition']
  });

  app.setNotFoundHandler((req, reply) => reply.code(404).send({ success: false, error: 'Not found' }));

  app.setErrorHandler((error, request, reply) => {
    const statusCode = error.statusCode || (error.validation ? 400 : 500);
    if (statusCode >= 500) request.log.error(error);
    reply.code(statusCode).send({
      success: false,
      error: statusCode >= 500 ? 'Internal Server Error' : error.message,
      code: error.code && !String(error.code).startsWith('FST_') ? error.code : undefined
    });
  });

  // ---- operational endpoints ----
  app.get('/live', async () => ({ status: 'ok' })); // liveness: process is up, no dependencies
  app.get('/health', async (req, reply) => {         // readiness: dependencies reachable
    const checks = { postgres: 'ok', redis: 'ok' };
    await Promise.all([
      withTimeout(pool.query('SELECT 1'), 2000, 'postgres').catch((e) => { checks.postgres = e.message; }),
      withTimeout(redis.ping(), 1500, 'redis').catch((e) => { checks.redis = e.message; })
    ]);
    const ok = checks.postgres === 'ok' && checks.redis === 'ok';
    return reply.code(ok ? 200 : 503).send({ status: ok ? 'ok' : 'degraded', service: env.appName, checks });
  });
  app.get('/ready', async (req, reply) => app.inject({ method: 'GET', url: '/health' }).then((r) => reply.code(r.statusCode).send(r.json())));

  app.get('/metrics', async (req, reply) => {
    if (env.metricsToken) {
      if (req.headers.authorization !== `Bearer ${env.metricsToken}`) return reply.code(401).send({ error: 'Unauthorized' });
    } else if (env.isProd) {
      return reply.code(404).send({ error: 'Not found' }); // set METRICS_TOKEN to expose metrics in production
    }
    return reply.type(metrics.register.contentType).send(await metrics.register.metrics());
  });

  // ---- API routes: rate limits shared across all instances through Redis ----
  const limits = { create: env.rateLimitCreate, api: env.rateLimitApi, redirect: env.rateLimitRedirect };
  await app.register(async (api) => {
    await api.register(rateLimit, {
      global: false,
      redis,
      nameSpace: 'rl:api:',
      skipOnError: true, // if Redis is down, fail open rather than reject traffic
      timeWindow: env.rateLimitWindowMs
    });
    await api.register(apiRoutes, { limits });
  });

  // ---- redirect route: in-memory per-instance limiter (no Redis round trip on the hot path) ----
  await app.register(async (hot) => {
    await hot.register(rateLimit, { global: false, nameSpace: 'rl:hot:', timeWindow: env.rateLimitWindowMs });
    await hot.register(redirectRoutes, { limits });
  });

  return app;
}

module.exports = buildApp;
