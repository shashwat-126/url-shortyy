const net = require('net');
const validator = require('validator');
const env = require('../config/env');

class HttpError extends Error {
  constructor(statusCode, message, code) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
  }
}

function normalizeUrl(url) {
  const trimmed = String(url || '').trim();
  if (!trimmed) return '';
  return /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
}

function isPrivateIPv4(host) {
  const p = host.split('.').map(Number);
  if (p.length !== 4 || p.some((n) => Number.isNaN(n))) return false;
  const [a, b] = p;
  return (
    a === 0 || a === 10 || a === 127 ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 100 && b >= 64 && b <= 127)
  );
}

function isPrivateHost(host) {
  const h = host.replace(/^\[|\]$/g, '').toLowerCase();
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal')) return true;
  const kind = net.isIP(h);
  if (kind === 4) return isPrivateIPv4(h);
  if (kind === 6) return h === '::1' || h === '::' || h.startsWith('fc') || h.startsWith('fd') || h.startsWith('fe80');
  return false;
}

const ownHost = (() => {
  try { return new URL(env.baseUrl).host.toLowerCase(); } catch { return ''; }
})();

function validateOriginalUrl(input) {
  const normalized = normalizeUrl(input);
  if (!normalized) throw new HttpError(400, 'originalUrl is required', 'INVALID_URL');
  if (normalized.length > env.maxUrlLength) {
    throw new HttpError(400, `URL is too long (max ${env.maxUrlLength} characters)`, 'URL_TOO_LONG');
  }

  const ok = validator.isURL(normalized, {
    protocols: ['http', 'https'],
    require_protocol: true,
    require_valid_protocol: true,
    require_host: true,
    allow_underscores: false,
    allow_trailing_dot: false
  });
  if (!ok) throw new HttpError(400, 'Invalid URL', 'INVALID_URL');

  let parsed;
  try { parsed = new URL(normalized); } catch { throw new HttpError(400, 'Invalid URL', 'INVALID_URL'); }

  if (parsed.username || parsed.password) {
    throw new HttpError(400, 'URLs with embedded credentials are not allowed', 'URL_NOT_ALLOWED');
  }
  const host = parsed.hostname.toLowerCase();
  if (isPrivateHost(host)) {
    throw new HttpError(400, 'Private or local addresses cannot be shortened', 'URL_NOT_ALLOWED');
  }
  if (ownHost && parsed.host.toLowerCase() === ownHost) {
    throw new HttpError(400, 'Shortening a short link is not allowed', 'URL_NOT_ALLOWED');
  }
  if (env.blockedDomains.some((d) => host === d || host.endsWith(`.${d}`))) {
    throw new HttpError(400, 'This domain is blocked', 'URL_BLOCKED');
  }
  return parsed.toString();
}

const RESERVED = new Set([
  'api', 'health', 'live', 'ready', 'metrics', 'admin', 'static', 'assets', 'qr',
  'favicon', 'robots', 'sitemap', 'login', 'logout', 'signup', 'docs', 'v1', 'status'
]);
const CODE_RE = /^[A-Za-z0-9_-]{1,32}$/;
const ALIAS_RE = /^[A-Za-z0-9_-]{3,32}$/;

const isValidCode = (code) => typeof code === 'string' && CODE_RE.test(code);

function validateAlias(alias) {
  if (!ALIAS_RE.test(alias)) {
    throw new HttpError(400, 'Alias must be 3-32 characters: letters, numbers, - or _', 'INVALID_ALIAS');
  }
  if (RESERVED.has(alias.toLowerCase())) {
    throw new HttpError(400, 'This alias is reserved', 'INVALID_ALIAS');
  }
  return alias;
}

module.exports = { HttpError, normalizeUrl, validateOriginalUrl, validateAlias, isValidCode };
