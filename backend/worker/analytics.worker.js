// Standalone analytics worker: `npm run worker` (used by docker-compose / a separate Render worker).
// Scale it horizontally: run as many copies as you need, jobs are distributed by BullMQ.
const env = require('../src/config/env');
const pool = require('../src/db/postgres');
const { redis } = require('../src/db/redis');
const { migrate } = require('../src/db/migrate');
const { startAnalyticsWorker } = require('../src/modules/analytics/analytics.worker');

async function main() {
  await migrate(pool, console);
  const w = startAnalyticsWorker(console);

  let stopping = false;
  const shutdown = async (signal) => {
    if (stopping) return;
    stopping = true;
    console.log(`${signal} received, draining worker...`);
    try {
      await w.close();
      await pool.end();
      redis.disconnect();
    } finally {
      process.exit(0);
    }
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

main().catch((err) => { console.error('Worker failed to start', err); process.exit(1); });
