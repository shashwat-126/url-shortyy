const QRCode = require('qrcode');

const HEX = /^[0-9a-fA-F]{6}$/;

function options(query) {
  const size = Math.min(1024, Math.max(128, Number(query.size) || 320));
  const ecc = ['L', 'M', 'Q', 'H'].includes(String(query.ecc || '').toUpperCase()) ? String(query.ecc).toUpperCase() : 'M';
  const dark = HEX.test(query.dark || '') ? `#${query.dark}` : '#0f172a';
  const light = HEX.test(query.light || '') ? `#${query.light}` : '#ffffff';
  return { size, ecc, dark, light };
}

async function renderQr(text, query = {}) {
  const { size, ecc, dark, light } = options(query);
  const format = String(query.format || 'png').toLowerCase() === 'svg' ? 'svg' : 'png';
  const common = { errorCorrectionLevel: ecc, margin: 2, color: { dark, light } };
  if (format === 'svg') {
    return { format, contentType: 'image/svg+xml; charset=utf-8', body: await QRCode.toString(text, { ...common, type: 'svg', width: size }) };
  }
  return { format, contentType: 'image/png', body: await QRCode.toBuffer(text, { ...common, type: 'png', width: size }) };
}

module.exports = { renderQr };
