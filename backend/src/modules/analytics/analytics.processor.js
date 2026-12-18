// Turns many small BullMQ jobs into few large Postgres transactions.
//
// BullMQ runs `concurrency` jobs at once; each job's processor just parks its event in `buffer`
// and waits. When the buffer reaches batchSize (or batchFlushMs elapses) the whole buffer is written
// in ONE transaction and every waiting job is resolved. If the write fails, every job in the batch
// rejects and BullMQ retries it; event_id makes that retry idempotent (no double counting).
const env = require('../../config/env');
const metrics = require('../../lib/metrics');

function createBatcher({ batchSize = env.batchSize, flushMs = env.batchFlushMs, write } = {}) {
  // required lazily so the batcher can be unit-tested without a database
  const writeEvents = write || ((events) => require('./analytics.repository').writeBatch(events));
  let buffer = [];
  let timer = null;
  let flushing = Promise.resolve();

  function schedule() {
    if (timer || !buffer.length) return;
    timer = setTimeout(() => { timer = null; flush(); }, flushMs);
  }

  function flush() {
    if (timer) { clearTimeout(timer); timer = null; }
    if (!buffer.length) return flushing;
    const batch = buffer;
    buffer = [];
    // Serialize flushes so one worker never opens overlapping big transactions.
    flushing = flushing.then(async () => {
      try {
        await writeEvents(batch.map((b) => b.event));
        const now = Date.now();
        metrics.analyticsFlushed.inc(batch.length);
        metrics.analyticsBatchSize.observe(batch.length);
        batch.forEach((b) => {
          metrics.analyticsLag.observe(Math.max(0, now - b.event.ts) / 1000);
          b.resolve();
        });
      } catch (err) {
        batch.forEach((b) => b.reject(err));
      }
    });
    return flushing;
  }

  function add(event) {
    return new Promise((resolve, reject) => {
      buffer.push({ event, resolve, reject });
      if (buffer.length >= batchSize) flush();
      else schedule();
    });
  }

  return { add, flush, get pending() { return buffer.length; } };
}

module.exports = { createBatcher };
