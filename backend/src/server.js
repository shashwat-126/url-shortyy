const env = require('./config/env');
const buildApp = require('./app');
const pool = require('./db/postgres');
const { redis, describeTarget: describeRedis } = require('./db/redis');
const { migrateWithRetry } = require('./db/migrate');
const { closeQueue } = require('./modules/analytics/analytics.queue');
const { startAnalyticsWorker } = require('./modules/analytics/analytics.worker');

async function start() {
  const app = await buildApp();
  let analyticsWorker;

  try {
    app.log.info(`Postgres target: ${pool.describeTarget()}`);
    app.log.info(`Redis target: ${describeRedis()}`);
    await migrateWithRetry(pool, app.log);
    if (env.analyticsEnabled && env.embeddedWorker) analyticsWorker = startAnalyticsWorker(app.log);
    await app.listen({ host: '0.0.0.0', port: env.port });
  } catch (error) {
    app.log.error(error);
    process.exit(1);
  }

  let stopping = false;
  const shutdown = async (signal) => {
    if (stopping) return;
    stopping = true;
    app.log.info(`${signal} received, shutting down gracefully`);
    const force = setTimeout(() => process.exit(1), 25000);
    force.unref();
    try {
      await app.close();                       // stop accepting, finish in-flight requests
      if (analyticsWorker) await analyticsWorker.close(); // flush buffered click events
      await closeQueue();
      await pool.end();
      redis.disconnect();
      process.exit(0);
    } catch (err) {
      app.log.error(err);
      process.exit(1);
    }
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

start();
