// Tiny dependency-free user-agent classifier. Good enough for dashboards; not a fingerprinting tool.
const BOT_RE = /bot|crawler|spider|slurp|facebookexternalhit|embedly|preview|whatsapp|telegram|discord|slack|curl|wget|python-requests|httpclient|headless|lighthouse|monitor|uptime|pingdom/i;

function parseUserAgent(ua = '') {
  const s = String(ua);
  const isBot = !s || BOT_RE.test(s);

  let browser = 'Other';
  if (/edg(e|a|ios)?\//i.test(s)) browser = 'Edge';
  else if (/opr\/|opera/i.test(s)) browser = 'Opera';
  else if (/samsungbrowser/i.test(s)) browser = 'Samsung Internet';
  else if (/firefox|fxios/i.test(s)) browser = 'Firefox';
  else if (/chrome|crios/i.test(s)) browser = 'Chrome';
  else if (/safari/i.test(s)) browser = 'Safari';

  let os = 'Other';
  if (/windows/i.test(s)) os = 'Windows';
  else if (/android/i.test(s)) os = 'Android';
  else if (/iphone|ipad|ipod/i.test(s)) os = 'iOS';
  else if (/mac os x|macintosh/i.test(s)) os = 'macOS';
  else if (/cros/i.test(s)) os = 'ChromeOS';
  else if (/linux/i.test(s)) os = 'Linux';

  let device = 'desktop';
  if (/ipad|tablet/i.test(s) || (/android/i.test(s) && !/mobile/i.test(s))) device = 'tablet';
  else if (/mobi|iphone|ipod|android/i.test(s)) device = 'mobile';

  return { isBot, browser, os, device };
}

function refererHost(referer) {
  if (!referer) return null;
  try { return new URL(referer).hostname.toLowerCase().replace(/^www\./, '') || null; } catch { return null; }
}

module.exports = { parseUserAgent, refererHost };
