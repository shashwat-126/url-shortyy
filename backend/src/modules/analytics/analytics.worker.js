const { Worker } = require('bullmq');
const env = require('../../config/env');
const { createBullConnection } = require('../../db/redis');
const { createBatcher } = require('./analytics.processor');
const { purgeOldEvents } = require('./analytics.repository');

function startAnalyticsWorker(log = console) {
  const batcher = createBatcher();

  const worker = new Worker(env.queueName, (job) => batcher.add(job.data), {
    connection: createBullConnection('worker'),
    concurrency: env.workerConcurrency,
    lockDuration: 60000,
    stalledInterval: 60000,
    drainDelay: 5 // seconds between empty polls: keeps idle Redis command usage low
  });

  worker.on('failed', (job, err) => console.warn(`[worker] job ${job?.id} failed: ${err.message}`));
  worker.on('error', (err) => console.error('[worker]', err.message));

  // Retention: raw events older than N days are deleted in small chunks; daily aggregates stay forever.
  let purgeTimer;
  if (env.retentionDays > 0) {
    const purge = async () => {
      try {
        let n;
        do { n = await purgeOldEvents(env.retentionDays); } while (n >= 20000);
      } catch (err) { console.error('[retention]', err.message); }
    };
    purgeTimer = setInterval(purge, 6 * 3600 * 1000);
    purgeTimer.unref();
    setTimeout(purge, 30000).unref();
  }

  async function close() {
    clearInterval(purgeTimer);
    await worker.close();      // stop taking jobs, wait for running ones
    await batcher.flush();     // write anything still buffered
  }

  log.info?.(`Analytics worker started (concurrency=${env.workerConcurrency}, batch=${env.batchSize})`);
  return { worker, batcher, close };
}

module.exports = { startAnalyticsWorker };
