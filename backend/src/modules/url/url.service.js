const crypto = require('crypto');
const env = require('../../config/env');
const generateShortCode = require('../../utils/generateShortCode');
const { HttpError, validateOriginalUrl, validateAlias } = require('../../lib/url');
const metrics = require('../../lib/metrics');
const repo = require('./url.repository');
const cache = require('./url.cache');

const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

function resolveExpiry({ expiresAt, expiresInDays }) {
  if (expiresAt) {
    const d = new Date(expiresAt);
    if (Number.isNaN(d.getTime()) || d.getTime() <= Date.now()) {
      throw new HttpError(400, 'expiresAt must be a valid future date', 'INVALID_EXPIRY');
    }
    return d;
  }
  if (expiresInDays) {
    const days = Number(expiresInDays);
    if (!Number.isFinite(days) || days < 1 || days > 3650) {
      throw new HttpError(400, 'expiresInDays must be between 1 and 3650', 'INVALID_EXPIRY');
    }
    return new Date(Date.now() + days * 86400000);
  }
  return null;
}

const shortUrlFor = (code) => `${env.baseUrl}/${code}`;

function present(row, extra = {}) {
  return {
    shortCode: row.short_code,
    shortUrl: shortUrlFor(row.short_code),
    qrUrl: `${env.baseUrl}/api/v1/urls/${row.short_code}/qr`,
    originalUrl: row.original_url,
    redirectType: row.redirect_type,
    customAlias: row.custom_alias,
    clickCount: Number(row.click_count || 0),
    isActive: row.is_active,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    expiresAt: row.expires_at,
    lastClickedAt: row.last_clicked_at,
    ...extra
  };
}

async function createShortUrl({ originalUrl, redirectType, customAlias, expiresAt, expiresInDays }) {
  const url = validateOriginalUrl(originalUrl);
  const type = redirectType === undefined ? env.defaultRedirectType : Number(redirectType);
  if (![301, 302].includes(type)) throw new HttpError(400, 'redirectType must be 301 or 302', 'INVALID_REDIRECT_TYPE');
  const expiry = resolveExpiry({ expiresAt, expiresInDays });

  const manageToken = crypto.randomBytes(24).toString('base64url');
  const base = { originalUrl: url, redirectType: type, expiresAt: expiry, manageTokenHash: sha256(manageToken) };

  let row;
  if (customAlias) {
    const alias = validateAlias(String(customAlias).trim());
    try {
      row = await repo.insert({ ...base, shortCode: alias, customAlias: true });
    } catch (err) {
      if (err.code === '23505') throw new HttpError(409, 'Custom alias already taken', 'ALIAS_TAKEN');
      throw err;
    }
  } else {
    for (let attempt = 0; attempt < 6 && !row; attempt++) {
      try {
        row = await repo.insert({ ...base, shortCode: generateShortCode(env.codeLength), customAlias: false });
      } catch (err) {
        if (err.code !== '23505') throw err;
        metrics.codeCollisions.inc();
      }
    }
    if (!row) throw new HttpError(503, 'Could not allocate a short code, please retry', 'CODE_ALLOCATION_FAILED');
  }

  metrics.urlsCreated.inc();
  await cache.primeFromRow(row);
  // manageToken is shown exactly once; only its hash is stored.
  return present(row, { manageToken });
}

async function getUrl(shortCode) {
  const row = await repo.findByShortCode(shortCode);
  if (!row) throw new HttpError(404, 'Short URL not found', 'NOT_FOUND');
  return present(row);
}

async function assertOwner(shortCode, token) {
  const row = await repo.findByShortCode(shortCode);
  if (!row) throw new HttpError(404, 'Short URL not found', 'NOT_FOUND');
  const ok = token && row.manage_token_hash &&
    crypto.timingSafeEqual(Buffer.from(sha256(token)), Buffer.from(row.manage_token_hash.trim()));
  if (!ok) throw new HttpError(403, 'Invalid or missing management token', 'FORBIDDEN');
  return row;
}

async function updateUrl(shortCode, token, body) {
  await assertOwner(shortCode, token);
  const patch = {};
  if (body.originalUrl !== undefined) patch.originalUrl = validateOriginalUrl(body.originalUrl);
  if (body.redirectType !== undefined) {
    if (![301, 302].includes(Number(body.redirectType))) throw new HttpError(400, 'redirectType must be 301 or 302', 'INVALID_REDIRECT_TYPE');
    patch.redirectType = Number(body.redirectType);
  }
  if (body.isActive !== undefined) patch.isActive = Boolean(body.isActive);
  if (body.expiresAt === null) patch.clearExpiry = true;
  else if (body.expiresAt !== undefined || body.expiresInDays !== undefined) {
    patch.expiresAt = resolveExpiry(body);
  }
  const row = await repo.update(shortCode, patch);
  await cache.invalidate(shortCode);
  return present(row);
}

async function deleteUrl(shortCode, token) {
  await assertOwner(shortCode, token);
  await repo.remove(shortCode);
  await cache.invalidate(shortCode, { tombstone: true });
}

module.exports = { createShortUrl, getUrl, updateUrl, deleteUrl, assertOwner, shortUrlFor };
