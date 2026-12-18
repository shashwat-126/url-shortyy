import http from 'k6/http'
import { check } from 'k6'
import { SharedArray } from 'k6/data'

const codes = new SharedArray('codes', () => JSON.parse(open('./codes.json')))
const BASE = __ENV.BASE_URL || 'http://localhost'
const RATE = Number(__ENV.RATE || 200)

export const options = {
  scenarios: { s: { executor: 'constant-arrival-rate', rate: RATE, timeUnit: '1s',
    duration: __ENV.DURATION || '20s', preAllocatedVUs: 50, maxVUs: 500 } },
  summaryTrendStats: ['avg', 'med', 'p(95)', 'p(99)', 'max'],
}

export default function () {
  const code = codes[Math.floor(Math.random() * codes.length)]
  const res = http.get(`${BASE}/${code}`, {
    redirects: 0, timeout: '5s',
    headers: { 'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) Chrome/120 Safari/537.36' },
  })
  const ok = check(res, { 'is 302': (r) => r.status === 302 })
  if (!ok && __ITER < 3) console.log(`status=${res.status} error="${res.error}" body="${String(res.body).slice(0, 100)}"`)
}
