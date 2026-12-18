// Idempotent schema migrations. Safe to run on every boot, from many instances at once
// (guarded by a Postgres advisory lock). Also upgrades the old schema in place.
const LOCK_ID = 727274; // arbitrary app-wide constant
const SCHEMA_VERSION = 2; // bump when STEPS / fixes change

const STEPS = [
  `CREATE TABLE IF NOT EXISTS urls (
     id BIGSERIAL PRIMARY KEY,
     short_code VARCHAR(32) UNIQUE NOT NULL,
     original_url TEXT NOT NULL,
     custom_alias BOOLEAN NOT NULL DEFAULT FALSE,
     created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
     updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
     expires_at TIMESTAMPTZ NULL,
     is_active BOOLEAN NOT NULL DEFAULT TRUE,
     redirect_type SMALLINT NOT NULL DEFAULT 302 CHECK (redirect_type IN (301, 302)),
     click_count BIGINT NOT NULL DEFAULT 0
   )`,
  `ALTER TABLE urls ADD COLUMN IF NOT EXISTS manage_token_hash CHAR(64)`,
  `ALTER TABLE urls ADD COLUMN IF NOT EXISTS last_clicked_at TIMESTAMPTZ`,

  `CREATE TABLE IF NOT EXISTS click_events (
     id BIGSERIAL PRIMARY KEY,
     event_id UUID,
     short_code VARCHAR(32) NOT NULL,
     clicked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
     ip_hash CHAR(64),
     user_agent TEXT,
     referer TEXT
   )`,
  `ALTER TABLE click_events ADD COLUMN IF NOT EXISTS event_id UUID`,
  `ALTER TABLE click_events ADD COLUMN IF NOT EXISTS referer_host TEXT`,
  `ALTER TABLE click_events ADD COLUMN IF NOT EXISTS browser TEXT`,
  `ALTER TABLE click_events ADD COLUMN IF NOT EXISTS os TEXT`,
  `ALTER TABLE click_events ADD COLUMN IF NOT EXISTS device TEXT`,
  `ALTER TABLE click_events ADD COLUMN IF NOT EXISTS country CHAR(2)`,
  `ALTER TABLE click_events ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'link'`,

  `CREATE TABLE IF NOT EXISTS daily_click_stats (
     short_code VARCHAR(32) NOT NULL,
     day DATE NOT NULL,
     click_count BIGINT NOT NULL DEFAULT 0,
     PRIMARY KEY (short_code, day)
   )`,

  `CREATE UNIQUE INDEX IF NOT EXISTS uq_click_events_event_id ON click_events(event_id) WHERE event_id IS NOT NULL`,
  `CREATE INDEX IF NOT EXISTS idx_click_events_code_time ON click_events(short_code, clicked_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_click_events_clicked_at ON click_events(clicked_at)`,
  `CREATE INDEX IF NOT EXISTS idx_urls_expires_at ON urls(expires_at) WHERE expires_at IS NOT NULL`
];

// Old installs used TIMESTAMP (no tz). Convert once, treating stored values as UTC.
const TZ_FIXES = [
  ['urls', 'created_at'], ['urls', 'updated_at'], ['urls', 'expires_at'], ['click_events', 'clicked_at']
];

// Widen short_code (old schema had VARCHAR(16)) only when needed, so boots don't take needless table locks.
const WIDEN = ['urls', 'click_events', 'daily_click_stats'];

async function migrate(pool, log = console) {
  const client = await pool.connect();
  try {
    await client.query('SELECT pg_advisory_lock($1)', [LOCK_ID]);
    await client.query('CREATE TABLE IF NOT EXISTS schema_migrations (version INT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW())');
    const current = await client.query('SELECT COALESCE(MAX(version), 0) AS v FROM schema_migrations');
    if (Number(current.rows[0].v) >= SCHEMA_VERSION) return; // fast path: nothing to do, no table locks taken
    for (const sql of STEPS) await client.query(sql);
    // CREATE TABLE IF NOT EXISTS above does not touch old tables, so widen/convert them here.
    for (const table of WIDEN) {
      const { rows } = await client.query(
        `SELECT character_maximum_length AS len FROM information_schema.columns
         WHERE table_name = $1 AND column_name = 'short_code'`,
        [table]
      );
      if (rows[0] && rows[0].len && rows[0].len < 32) {
        await client.query(`ALTER TABLE ${table} ALTER COLUMN short_code TYPE VARCHAR(32)`);
      }
    }
    for (const [table, column] of TZ_FIXES) {
      const { rows } = await client.query(
        `SELECT data_type FROM information_schema.columns WHERE table_name = $1 AND column_name = $2`,
        [table, column]
      );
      if (rows[0] && rows[0].data_type === 'timestamp without time zone') {
        await client.query(
          `ALTER TABLE ${table} ALTER COLUMN ${column} TYPE TIMESTAMPTZ USING ${column} AT TIME ZONE 'UTC'`
        );
      }
    }
    await client.query('INSERT INTO schema_migrations (version) VALUES ($1) ON CONFLICT DO NOTHING', [SCHEMA_VERSION]);
    log.info ? log.info('Database migrations applied') : log.log('Database migrations applied');
  } finally {
    try { await client.query('SELECT pg_advisory_unlock($1)', [LOCK_ID]); } catch (_) { /* ignore */ }
    client.release();
  }
}

module.exports = { migrate };
