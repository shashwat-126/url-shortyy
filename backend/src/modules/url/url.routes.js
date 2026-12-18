const env = require('../../config/env');
const metrics = require('../../lib/metrics');
const { isValidCode, HttpError } = require('../../lib/url');
const service = require('./url.service');
const cache = require('./url.cache');
const { trackClick } = require('../analytics/analytics.queue');
const { getAnalytics } = require('../analytics/analytics.repository');
const { renderQr } = require('../qr/qr.service');

const codeParams = {
  type: 'object',
  properties: { shortCode: { type: 'string', minLength: 1, maxLength: 32 } },
  required: ['shortCode']
};

const createSchema = {
  body: {
    type: 'object',
    required: ['originalUrl'],
    additionalProperties: false,
    properties: {
      originalUrl: { type: 'string', minLength: 1, maxLength: 4096 },
      redirectType: { type: 'integer', enum: [301, 302] },
      customAlias: { type: 'string', maxLength: 32 },
      expiresAt: { type: 'string', maxLength: 40 },
      expiresInDays: { type: 'integer', minimum: 1, maximum: 3650 }
    }
  }
};

const updateSchema = {
  params: codeParams,
  body: {
    type: 'object',
    additionalProperties: false,
    minProperties: 1,
    properties: {
      originalUrl: { type: 'string', minLength: 1, maxLength: 4096 },
      redirectType: { type: 'integer', enum: [301, 302] },
      isActive: { type: 'boolean' },
      expiresAt: { type: ['string', 'null'], maxLength: 40 },
      expiresInDays: { type: 'integer', minimum: 1, maximum: 3650 }
    }
  }
};

// max <= 0 disables the limiter for that route group (useful for load tests)
const rl = (max) => (max > 0 ? { rateLimit: { max, timeWindow: env.rateLimitWindowMs } } : { rateLimit: false });

const token = (req) => req.headers['x-manage-token'] || '';

// ---------- management API (create / read / update / delete / analytics / QR) ----------
async function apiRoutes(app, { limits }) {
  app.post('/api/v1/urls', { schema: createSchema, config: rl(limits.create) },
    async (req, reply) => {
      const data = await service.createShortUrl(req.body);
      return reply.code(201).send({ success: true, data });
    });

  app.get('/api/v1/urls/:shortCode', { schema: { params: codeParams }, config: rl(limits.api) },
    async (req) => ({ success: true, data: await service.getUrl(req.params.shortCode) }));

  app.patch('/api/v1/urls/:shortCode', { schema: updateSchema, config: rl(limits.api) },
    async (req) => ({ success: true, data: await service.updateUrl(req.params.shortCode, token(req), req.body) }));

  app.delete('/api/v1/urls/:shortCode', { schema: { params: codeParams }, config: rl(limits.api) },
    async (req, reply) => {
      await service.deleteUrl(req.params.shortCode, token(req));
      return reply.code(204).send();
    });

  app.get('/api/v1/urls/:shortCode/analytics', {
    schema: {
      params: codeParams,
      querystring: { type: 'object', properties: { days: { type: 'integer', minimum: 1, maximum: 90, default: 30 } } }
    },
    config: rl(limits.api)
  }, async (req) => {
    await service.assertOwner(req.params.shortCode, token(req));
    return { success: true, data: await getAnalytics(req.params.shortCode, req.query.days || 30) };
  });

  app.get('/api/v1/urls/:shortCode/qr', { schema: { params: codeParams }, config: rl(limits.api) },
    async (req, reply) => {
      const { shortCode } = req.params;
      const target = isValidCode(shortCode) ? await cache.getRedirectTarget(shortCode) : null;
      if (!target) throw new HttpError(404, 'Short URL not found', 'NOT_FOUND');

      // ?s=qr lets the redirect route attribute scans separately from normal link clicks
      const { body, contentType, format } = await renderQr(`${service.shortUrlFor(shortCode)}?s=qr`, req.query);
      reply
        .header('Content-Type', contentType)
        .header('Cache-Control', 'public, max-age=86400')
        .header('Cross-Origin-Resource-Policy', 'cross-origin');
      if (req.query.download === '1' || req.query.download === 'true') {
        reply.header('Content-Disposition', `attachment; filename="${shortCode}-qr.${format}"`);
      }
      return reply.send(body);
    });
}

// ---------- hot path: redirects ----------
async function redirectRoutes(app, { limits }) {
  app.get('/:shortCode', {
    config: rl(limits.redirect)
  }, async (req, reply) => {
    const started = process.hrtime.bigint();
    const done = (result) => {
      metrics.redirects.inc({ result });
      metrics.redirectDuration.observe({ result }, Number(process.hrtime.bigint() - started) / 1e9);
    };

    const { shortCode } = req.params;
    if (!isValidCode(shortCode)) { // cheap rejection: favicon.ico, scanners, junk never touch Redis/Postgres
      done('invalid');
      return reply.code(404).type('application/json').send({ success: false, error: 'Short URL not found' });
    }

    const target = await cache.getRedirectTarget(shortCode);
    if (!target) {
      done('not_found');
      return reply.code(404).send({ success: false, error: 'Short URL not found' });
    }
    if (!target.a) {
      done('inactive');
      return reply.code(410).send({ success: false, error: 'Short URL is inactive' });
    }
    if (target.e && target.e <= Date.now()) {
      done('expired');
      return reply.code(410).send({ success: false, error: 'Short URL has expired' });
    }

    if (req.method === 'GET') trackClick(req, shortCode, req.query && req.query.s === 'qr' ? 'qr' : 'link');

    // 302: never cached by browsers, so every click is counted. 301: cacheable, so repeat clicks by the same browser are not.
    reply.header('Cache-Control', target.t === 301 ? 'public, max-age=3600' : 'private, no-cache');
    done('redirect');
    return reply.redirect(target.u, target.t);
  });
}

module.exports = { apiRoutes, redirectRoutes };
