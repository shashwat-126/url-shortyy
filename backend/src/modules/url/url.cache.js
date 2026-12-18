// Two-level read-through cache for redirect lookups:
//   L1 = per-process LRU (microseconds, no network)   L2 = Redis/Upstash (shared)   then Postgres.
// Redis problems never break redirects: every L2 call is wrapped and falls through to Postgres.
const env = require('../../config/env');
const { redis } = require('../../db/redis');
const { TtlLru } = require('../../lib/lru');
const metrics = require('../../lib/metrics');
const repo = require('./url.repository');

const NEGATIVE = Symbol('negative');
const l1 = new TtlLru({ max: env.l1MaxEntries, ttlMs: env.l1TtlMs });
const inflight = new Map(); // request coalescing: 1 DB/Redis lookup per code at a time per process

const key = (code) => `u:${code}`;

function toEntry(row) {
  return {
    u: row.original_url,
    t: row.redirect_type,
    a: row.is_active ? 1 : 0,
    e: row.expires_at ? new Date(row.expires_at).getTime() : 0
  };
}

function ttlFor(entry) {
  let ttl = env.cacheTtlSeconds;
  if (entry.e) ttl = Math.min(ttl, Math.max(1, Math.floor((entry.e - Date.now()) / 1000)));
  return ttl;
}

// A slow or dead Redis must never slow a redirect down: give up quickly and use Postgres.
const withTimeout = (promise) => Promise.race([
  promise,
  new Promise((_, reject) => setTimeout(() => reject(new Error('cache timeout')), env.cacheOpTimeoutMs).unref())
]);

async function redisGet(code) {
  try { return await withTimeout(redis.get(key(code))); } catch { return null; }
}
async function redisSet(code, value, ttl) {
  try { await withTimeout(redis.set(key(code), value, 'EX', ttl)); } catch { /* cache is best-effort */ }
}

async function load(code) {
  const raw = await redisGet(code);
  if (raw !== null) {
    if (raw === '0') { metrics.cacheLookups.inc({ layer: 'negative' }); return NEGATIVE; }
    try {
      const entry = JSON.parse(raw);
      metrics.cacheLookups.inc({ layer: 'l2' });
      return entry;
    } catch { /* corrupted entry: fall through to DB */ }
  }

  const row = await repo.findForRedirect(code);
  if (!row) {
    metrics.cacheLookups.inc({ layer: 'miss' });
    await redisSet(code, '0', env.negativeCacheTtlSeconds); // blunts enumeration / dead-link hammering
    return NEGATIVE;
  }
  metrics.cacheLookups.inc({ layer: 'db' });
  const entry = toEntry(row);
  await redisSet(code, JSON.stringify(entry), ttlFor(entry));
  return entry;
}

/** @returns {Promise<{u:string,t:number,a:0|1,e:number}|null>} null when the code does not exist */
async function getRedirectTarget(code) {
  if (env.l1Enabled) {
    const hit = l1.get(code);
    if (hit !== undefined) {
      metrics.cacheLookups.inc({ layer: 'l1' });
      return hit === NEGATIVE ? null : hit;
    }
  }

  let pending = inflight.get(code);
  if (!pending) {
    pending = load(code).finally(() => inflight.delete(code));
    inflight.set(code, pending);
  }
  const result = await pending;

  if (env.l1Enabled) {
    l1.set(code, result, result === NEGATIVE ? Math.min(env.l1TtlMs, 2000) : env.l1TtlMs);
  }
  return result === NEGATIVE ? null : result;
}

/** Write-through after create/update so the first redirect is already a cache hit. */
async function primeFromRow(row) {
  const entry = toEntry(row);
  if (env.l1Enabled) l1.set(row.short_code, entry);
  await redisSet(row.short_code, JSON.stringify(entry), ttlFor(entry));
}

async function invalidate(code, { tombstone = false } = {}) {
  l1.delete(code);
  try {
    if (tombstone) await withTimeout(redis.set(key(code), '0', 'EX', env.negativeCacheTtlSeconds));
    else await withTimeout(redis.del(key(code)));
  } catch { /* best effort; TTL bounds staleness */ }
}

module.exports = { getRedirectTarget, primeFromRow, invalidate };
