const pool = require('../../db/postgres');

const COLS = 12;

/**
 * Persist a batch of click events atomically:
 *  1. bulk INSERT into click_events (ON CONFLICT event_id DO NOTHING => retries are idempotent)
 *  2. add per-code totals to urls.click_count  (one UPDATE for the whole batch, not one per click)
 *  3. upsert per-code/per-day totals into daily_click_stats (by the click's own day, not "today")
 * Returns the number of events newly inserted.
 */
async function writeBatch(events) {
  if (!events.length) return 0;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const values = [];
    const params = [];
    events.forEach((e, i) => {
      const o = i * COLS;
      values.push(`($${o + 1},$${o + 2},$${o + 3},$${o + 4},$${o + 5},$${o + 6},$${o + 7},$${o + 8},$${o + 9},$${o + 10},$${o + 11},$${o + 12})`);
      params.push(e.eventId, e.shortCode, new Date(e.ts), e.ipHash, e.userAgent, e.referer,
        e.refererHost, e.browser, e.os, e.device, e.country || null, e.source || 'link');
    });
    const inserted = await client.query(
      `INSERT INTO click_events
         (event_id, short_code, clicked_at, ip_hash, user_agent, referer, referer_host, browser, os, device, country, source)
       VALUES ${values.join(',')}
       ON CONFLICT (event_id) WHERE event_id IS NOT NULL DO NOTHING
       RETURNING event_id, short_code, clicked_at`,
      params
    );

    if (inserted.rowCount > 0) {
      const byCode = new Map();
      const byDay = new Map();
      for (const r of inserted.rows) {
        const c = byCode.get(r.short_code) || { n: 0, last: 0 };
        c.n += 1;
        c.last = Math.max(c.last, new Date(r.clicked_at).getTime());
        byCode.set(r.short_code, c);
        const day = new Date(r.clicked_at).toISOString().slice(0, 10);
        const k = `${r.short_code}|${day}`;
        byDay.set(k, (byDay.get(k) || 0) + 1);
      }

      // Sorted so concurrent workers lock rows in the same order (no deadlocks).
      const codes = [...byCode.keys()].sort();
      await client.query(
        `UPDATE urls u
            SET click_count = u.click_count + v.n,
                last_clicked_at = GREATEST(COALESCE(u.last_clicked_at, 'epoch'::timestamptz), v.last_at)
           FROM (SELECT * FROM unnest($1::text[], $2::int[], $3::timestamptz[]) AS t(code, n, last_at)) v
          WHERE u.short_code = v.code`,
        [codes, codes.map((c) => byCode.get(c).n), codes.map((c) => new Date(byCode.get(c).last))]
      );

      const dayKeys = [...byDay.keys()].sort();
      await client.query(
        `INSERT INTO daily_click_stats (short_code, day, click_count)
         SELECT code, day::date, n FROM unnest($1::text[], $2::text[], $3::int[]) AS t(code, day, n)
         ON CONFLICT (short_code, day)
         DO UPDATE SET click_count = daily_click_stats.click_count + EXCLUDED.click_count`,
        [dayKeys.map((k) => k.split('|')[0]), dayKeys.map((k) => k.split('|')[1]), dayKeys.map((k) => byDay.get(k))]
      );
    }

    await client.query('COMMIT');
    return inserted.rowCount;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

async function purgeOldEvents(retentionDays) {
  const { rowCount } = await pool.query(
    `DELETE FROM click_events
      WHERE id IN (SELECT id FROM click_events WHERE clicked_at < NOW() - ($1 || ' days')::interval LIMIT 20000)`,
    [String(retentionDays)]
  );
  return rowCount;
}

async function getAnalytics(shortCode, days) {
  const since = new Date(Date.now() - days * 86400000);
  const top = (col) => pool.query(
    `SELECT COALESCE(${col}, 'Unknown') AS label, COUNT(*)::int AS clicks
       FROM click_events WHERE short_code = $1 AND clicked_at >= $2
      GROUP BY 1 ORDER BY clicks DESC LIMIT 10`,
    [shortCode, since]
  );

  const [daily, totals, referrers, browsers, oses, devices, countries, sources] = await Promise.all([
    pool.query(
      `SELECT day::text AS day, click_count::int AS clicks FROM daily_click_stats
        WHERE short_code = $1 AND day >= $2::date ORDER BY day`,
      [shortCode, since]
    ),
    pool.query(
      `SELECT COUNT(*)::int AS events, COUNT(DISTINCT ip_hash)::int AS unique_visitors
         FROM click_events WHERE short_code = $1 AND clicked_at >= $2`,
      [shortCode, since]
    ),
    top('referer_host'), top('browser'), top('os'), top('device'), top('country'), top('source')
  ]);

  // fill missing days with zero so charts have a continuous axis
  const map = new Map(daily.rows.map((r) => [r.day, r.clicks]));
  const series = [];
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(Date.now() - i * 86400000).toISOString().slice(0, 10);
    series.push({ day: d, clicks: map.get(d) || 0 });
  }

  return {
    rangeDays: days,
    clicksInRange: series.reduce((a, b) => a + b.clicks, 0),
    uniqueVisitors: totals.rows[0].unique_visitors,
    daily: series,
    referrers: referrers.rows,
    browsers: browsers.rows,
    operatingSystems: oses.rows,
    devices: devices.rows,
    countries: countries.rows,
    sources: sources.rows
  };
}

module.exports = { writeBatch, purgeOldEvents, getAnalytics };
