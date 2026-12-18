const pool = require('../../db/postgres');

const COLUMNS = `short_code, original_url, custom_alias, redirect_type, click_count,
                 created_at, updated_at, expires_at, is_active, last_clicked_at`;

async function insert({ shortCode, originalUrl, customAlias, redirectType, expiresAt, manageTokenHash }) {
  const { rows } = await pool.query(
    `INSERT INTO urls (short_code, original_url, custom_alias, redirect_type, expires_at, manage_token_hash)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING ${COLUMNS}`,
    [shortCode, originalUrl, customAlias, redirectType, expiresAt, manageTokenHash]
  );
  return rows[0];
}

// Hot path: only the columns a redirect needs.
async function findForRedirect(shortCode) {
  const { rows } = await pool.query(
    `SELECT original_url, redirect_type, is_active, expires_at
     FROM urls WHERE short_code = $1`,
    [shortCode]
  );
  return rows[0] || null;
}

async function findByShortCode(shortCode) {
  const { rows } = await pool.query(`SELECT ${COLUMNS}, manage_token_hash FROM urls WHERE short_code = $1`, [shortCode]);
  return rows[0] || null;
}

async function update(shortCode, { originalUrl, redirectType, isActive, expiresAt, clearExpiry }) {
  const sets = ['updated_at = NOW()'];
  const params = [shortCode];
  const add = (sql, value) => { params.push(value); sets.push(sql.replace('?', `$${params.length}`)); };

  if (originalUrl !== undefined) add('original_url = ?', originalUrl);
  if (redirectType !== undefined) add('redirect_type = ?', redirectType);
  if (isActive !== undefined) add('is_active = ?', isActive);
  if (expiresAt !== undefined) add('expires_at = ?', expiresAt);
  if (clearExpiry) sets.push('expires_at = NULL');

  const { rows } = await pool.query(
    `UPDATE urls SET ${sets.join(', ')} WHERE short_code = $1 RETURNING ${COLUMNS}`,
    params
  );
  return rows[0] || null;
}

async function remove(shortCode) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const del = await client.query('DELETE FROM urls WHERE short_code = $1', [shortCode]);
    await client.query('DELETE FROM daily_click_stats WHERE short_code = $1', [shortCode]);
    await client.query('DELETE FROM click_events WHERE short_code = $1', [shortCode]);
    await client.query('COMMIT');
    return del.rowCount > 0;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

module.exports = { insert, findForRedirect, findByShortCode, update, remove };
