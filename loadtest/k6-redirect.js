// Redirect load test.  Seed first:  cd backend && node ../loadtest/seed.js 5000
//   k6 run -e BASE_URL=http://localhost -e RATE=2000 loadtest/k6-redirect.js
// Tip: set RATE_LIMIT_REDIRECT=0 on the server, otherwise a single load generator IP will get 429s.
import http from 'k6/http';
import { check } from 'k6';
import { SharedArray } from 'k6/data';

const codes = new SharedArray('codes', () => JSON.parse(open('./codes.json')));
const BASE = __ENV.BASE_URL || 'http://localhost';
const RATE = Number(__ENV.RATE || 1000);          // target requests per second
const DURATION = __ENV.DURATION || '60s';

export const options = {
  scenarios: {
    redirects: {
      executor: 'constant-arrival-rate',
      rate: RATE, timeUnit: '1s', duration: DURATION,
      preAllocatedVUs: 200, maxVUs: 2000
    }
  },
  thresholds: {
    http_req_failed: ['rate<0.01'],
    http_req_duration: ['p(95)<100', 'p(99)<250']
  },
  summaryTrendStats: ['avg', 'med', 'p(90)', 'p(95)', 'p(99)', 'max']
};

export default function () {
  const code = codes[Math.floor(Math.random() * codes.length)];
  const res = http.get(`${BASE}/${code}`, {
    redirects: 0, // measure OUR redirect, not the destination site
    headers: { 'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/120 Safari/537.36' },
    tags: { name: 'GET /:code' }
  });
  check(res, { 'is 302': (r) => r.status === 302 });
}
