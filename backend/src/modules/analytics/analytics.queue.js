const crypto = require('crypto');
const { Queue } = require('bullmq');
const env = require('../../config/env');
const { createBullConnection } = require('../../db/redis');
const metrics = require('../../lib/metrics');
const { parseUserAgent, refererHost } = require('../../lib/ua');

let queue;
let backlog = 0;
let backlogTimer;

function getQueue() {
  if (!queue) {
    queue = new Queue(env.queueName, {
      // enableOfflineQueue:false => add() fails fast while Redis is unreachable instead of buffering
      // events in memory forever (the event is counted as dropped and the redirect is unaffected).
      connection: createBullConnection('queue', { enableOfflineQueue: false }),
      defaultJobOptions: {
        attempts: 5,
        backoff: { type: 'exponential', delay: 2000 },
        removeOnComplete: true, // keeps Redis small and Upstash command/storage use low
        removeOnFail: { age: 24 * 3600, count: 1000 }
      }
    });
    queue.on('error', (err) => console.error('[queue]', err.message));
    if (env.maxQueueBacklog > 0) {
      const refresh = async () => {
        try {
          backlog = await queue.getWaitingCount();
          metrics.queueDepth.set(backlog);
        } catch { /* keep last value */ }
      };
      refresh();
      backlogTimer = setInterval(refresh, 10000);
      backlogTimer.unref();
    }
  }
  return queue;
}

const dailySalt = () => `${env.ipHashSalt}:${new Date().toISOString().slice(0, 10)}`;
const hashIp = (ip) => crypto.createHash('sha256').update(`${ip || ''}|${dailySalt()}`).digest('hex');

function countryFromHeaders(h) {
  const c = h['cf-ipcountry'] || h['x-vercel-ip-country'] || h['cloudfront-viewer-country'] || h['x-country-code'];
  return c && /^[A-Za-z]{2}$/.test(c) && c.toUpperCase() !== 'XX' ? c.toUpperCase() : null;
}

/**
 * Fire-and-forget: never delays or fails a redirect. Raw IPs are hashed (daily salt) before they
 * leave this process, so they never reach Redis or Postgres. Bots are ignored.
 */
function trackClick(req, shortCode, source = 'link') {
  if (!env.analyticsEnabled) return;
  const ua = req.headers['user-agent'] || '';
  const parsed = parseUserAgent(ua);
  if (parsed.isBot) {
    metrics.analyticsDropped.inc({ reason: 'bot' });
    return;
  }
  if (backlog > env.maxQueueBacklog) {
    metrics.analyticsDropped.inc({ reason: 'backpressure' });
    return;
  }
  const eventId = crypto.randomUUID();
  const referer = String(req.headers.referer || '').slice(0, 512);
  getQueue()
    .add('click', {
      eventId, shortCode, ts: Date.now(), ipHash: hashIp(req.ip), userAgent: ua.slice(0, 300),
      referer, refererHost: refererHost(referer), browser: parsed.browser, os: parsed.os,
      device: parsed.device, country: countryFromHeaders(req.headers), source
    }, { jobId: eventId })
    .then(() => metrics.analyticsEnqueued.inc())
    .catch((err) => {
      metrics.analyticsDropped.inc({ reason: 'enqueue_error' });
      req.log.warn({ err: err.message }, 'analytics enqueue failed');
    });
}

async function closeQueue() {
  clearInterval(backlogTimer);
  if (queue) await queue.close();
}

module.exports = { getQueue, trackClick, closeQueue };
