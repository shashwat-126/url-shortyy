// Prints the numbers you put on a resume, straight from /metrics:
//   node loadtest/metrics-summary.js http://localhost/metrics [token]
const url = process.argv[2] || 'http://localhost/metrics';
const token = process.argv[3] || process.env.METRICS_TOKEN;

function parse(text) {
  const rows = [];
  for (const line of text.split('\n')) {
    if (!line || line.startsWith('#')) continue;
    const m = line.match(/^([a-zA-Z_:][a-zA-Z0-9_:]*)(\{([^}]*)\})?\s+(\S+)$/);
    if (!m) continue;
    const labels = {};
    (m[3] || '').replace(/(\w+)="([^"]*)"/g, (_, k, v) => { labels[k] = v; });
    rows.push({ name: m[1], labels, value: Number(m[4]) });
  }
  return rows;
}
const sum = (rows, name, f = () => true) => rows.filter((r) => r.name === name && f(r.labels)).reduce((a, r) => a + r.value, 0);

// histogram quantile from cumulative buckets (aggregated over all label sets)
function quantile(rows, base, q) {
  const buckets = {};
  rows.filter((r) => r.name === `${base}_bucket`).forEach((r) => { buckets[r.labels.le] = (buckets[r.labels.le] || 0) + r.value; });
  const edges = Object.keys(buckets).map((le) => [le === '+Inf' ? Infinity : Number(le), buckets[le]]).sort((a, b) => a[0] - b[0]);
  const total = edges.length ? edges[edges.length - 1][1] : 0;
  if (!total) return NaN;
  const target = q * total;
  let prevEdge = 0, prevCount = 0;
  for (const [edge, count] of edges) {
    if (count >= target) {
      if (!isFinite(edge)) return prevEdge;
      return prevEdge + ((target - prevCount) / Math.max(1, count - prevCount)) * (edge - prevEdge);
    }
    prevEdge = edge; prevCount = count;
  }
  return NaN;
}

(async () => {
  const res = await fetch(url, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  if (!res.ok) { console.error(`GET ${url} -> ${res.status}`); process.exit(1); }
  const rows = parse(await res.text());
  const ms = (s) => (Number.isFinite(s) ? `${(s * 1000).toFixed(2)} ms` : 'n/a');

  const l1 = sum(rows, 'shortyy_cache_lookups_total', (l) => l.layer === 'l1');
  const l2 = sum(rows, 'shortyy_cache_lookups_total', (l) => l.layer === 'l2');
  const db = sum(rows, 'shortyy_cache_lookups_total', (l) => l.layer === 'db');
  const total = l1 + l2 + db;
  console.log('Redirects (server-side, since process start)');
  console.log(`  total redirects      : ${sum(rows, 'shortyy_redirects_total', (l) => l.result === 'redirect')}`);
  console.log(`  p50 / p95 / p99      : ${ms(quantile(rows, 'shortyy_redirect_duration_seconds', 0.5))} / ${ms(quantile(rows, 'shortyy_redirect_duration_seconds', 0.95))} / ${ms(quantile(rows, 'shortyy_redirect_duration_seconds', 0.99))}`);
  console.log('Cache');
  console.log(`  hit ratio (L1+L2)    : ${total ? (((l1 + l2) / total) * 100).toFixed(2) : 'n/a'} %   (L1 ${l1}, L2 ${l2}, Postgres ${db})`);
  console.log('Analytics pipeline');
  const flushed = sum(rows, 'shortyy_analytics_flushed_total');
  const batches = sum(rows, 'shortyy_analytics_batch_size_count');
  console.log(`  enqueued / flushed   : ${sum(rows, 'shortyy_analytics_enqueued_total')} / ${flushed}`);
  console.log(`  dropped (bot/backp.) : ${sum(rows, 'shortyy_analytics_dropped_total')}`);
  console.log(`  avg events per write : ${batches ? (flushed / batches).toFixed(1) : 'n/a'}   (${flushed} events in ${batches} transactions)`);
  console.log(`  click->DB lag p50/p95: ${(quantile(rows, 'shortyy_analytics_lag_seconds', 0.5)).toFixed(2)} s / ${(quantile(rows, 'shortyy_analytics_lag_seconds', 0.95)).toFixed(2)} s`);
  console.log(`  queue waiting now    : ${sum(rows, 'shortyy_analytics_queue_waiting')}`);
})();
