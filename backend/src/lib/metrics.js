const client = require('prom-client');

const register = new client.Registry();
client.collectDefaultMetrics({ register });

const redirectDuration = new client.Histogram({
  name: 'shortyy_redirect_duration_seconds',
  help: 'Server-side time to resolve and answer a redirect request',
  labelNames: ['result'],
  buckets: [0.0005, 0.001, 0.0025, 0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1],
  registers: [register]
});
const redirects = new client.Counter({
  name: 'shortyy_redirects_total', help: 'Redirect requests by outcome', labelNames: ['result'], registers: [register]
});
const cacheLookups = new client.Counter({
  name: 'shortyy_cache_lookups_total', help: 'URL lookups by where they were served from',
  labelNames: ['layer'], // l1 | l2 | db | negative | miss
  registers: [register]
});
const urlsCreated = new client.Counter({ name: 'shortyy_urls_created_total', help: 'Short URLs created', registers: [register] });
const codeCollisions = new client.Counter({ name: 'shortyy_code_collisions_total', help: 'Random short-code collisions retried', registers: [register] });
const analyticsEnqueued = new client.Counter({ name: 'shortyy_analytics_enqueued_total', help: 'Click events queued', registers: [register] });
const analyticsDropped = new client.Counter({ name: 'shortyy_analytics_dropped_total', help: 'Click events dropped', labelNames: ['reason'], registers: [register] });
const analyticsFlushed = new client.Counter({ name: 'shortyy_analytics_flushed_total', help: 'Click events written to Postgres', registers: [register] });
const analyticsBatchSize = new client.Histogram({
  name: 'shortyy_analytics_batch_size', help: 'Events per Postgres flush',
  buckets: [1, 5, 10, 25, 50, 100, 200, 500, 1000], registers: [register]
});
const analyticsLag = new client.Histogram({
  name: 'shortyy_analytics_lag_seconds', help: 'Time from click to being written to Postgres',
  buckets: [0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10, 30, 60, 300], registers: [register]
});
const queueDepth = new client.Gauge({ name: 'shortyy_analytics_queue_waiting', help: 'Jobs waiting in the analytics queue', registers: [register] });

module.exports = {
  register, redirectDuration, redirects, cacheLookups, urlsCreated, codeCollisions,
  analyticsEnqueued, analyticsDropped, analyticsFlushed, analyticsBatchSize, analyticsLag, queueDepth
};
