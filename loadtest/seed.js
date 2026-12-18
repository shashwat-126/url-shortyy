// Bulk-creates short URLs straight in Postgres (bypasses the API rate limit) and writes loadtest/codes.json.
//   cd backend && DATABASE_URL=... node ../loadtest/seed.js 5000
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { Pool } = require(path.join(__dirname, '../backend/node_modules/pg'));
const { migrate } = require('../backend/src/db/migrate');

const count = Number(process.argv[2] || 2000);
const url = process.env.DATABASE_URL;
if (!url) { console.error('Set DATABASE_URL'); process.exit(1); }
const local = /@(localhost|127\.0\.0\.1|postgres)(:|\/)/.test(url);
const pool = new Pool({ connectionString: url, ssl: local ? false : { rejectUnauthorized: false } });
const CHARS = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
const code = () => Array.from(crypto.randomBytes(8), (b) => CHARS[b % 62]).join('').slice(0, 7);

(async () => {
  await migrate(pool, console);
  const codes = new Set();
  while (codes.size < count) codes.add(code());
  const list = [...codes];
  for (let i = 0; i < list.length; i += 1000) {
    const chunk = list.slice(i, i + 1000);
    await pool.query(
      `INSERT INTO urls (short_code, original_url) SELECT c, 'https://example.com/loadtest/' || c FROM unnest($1::text[]) c ON CONFLICT DO NOTHING`,
      [chunk]
    );
  }
  fs.writeFileSync(path.join(__dirname, 'codes.json'), JSON.stringify(list));
  console.log(`Seeded ${list.length} URLs -> loadtest/codes.json`);
  await pool.end();
})().catch((e) => { console.error(e); process.exit(1); });
