import { useEffect, useMemo, useState } from 'react'
import { BarChart3 } from 'lucide-react'

function joinUrl(base, path) {
  return `${(base || '').replace(/\/$/, '')}${path}`
}

function formatDate(value) {
  if (!value) return 'N/A'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleString()
}

async function request(url, headers) {
  const response = await fetch(url, { headers })
  const text = await response.text()
  let payload = {}
  try {
    payload = text ? JSON.parse(text) : {}
  } catch {
    throw new Error(`Invalid server response: ${text.slice(0, 160)}`)
  }
  if (!response.ok) {
    throw new Error(payload.error || payload.message || `Request failed with status ${response.status}`)
  }
  return payload.data || payload
}

function Breakdown({ title, rows }) {
  if (!rows?.length) return null
  const max = Math.max(...rows.map((r) => r.clicks), 1)
  return (
    <div className="breakdown">
      <h3>{title}</h3>
      {rows.map((r) => (
        <div className="bar-row" key={r.label}>
          <span className="bar-label">{r.label}</span>
          <span className="bar-track"><span className="bar-fill" style={{ width: `${(r.clicks / max) * 100}%` }} /></span>
          <span className="bar-value">{r.clicks}</span>
        </div>
      ))}
    </div>
  )
}

export default function StatsCard({ apiBase, created }) {
  const [shortCode, setShortCode] = useState('')
  const [manageToken, setManageToken] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [data, setData] = useState(null)
  const [analytics, setAnalytics] = useState(null)

  // After creating a link, prefill the lookup so analytics are one click away.
  useEffect(() => {
    if (created?.shortCode) {
      setShortCode(created.shortCode)
      setManageToken(created.manageToken || '')
      setData(null)
      setAnalytics(null)
    }
  }, [created?.shortCode, created?.manageToken])

  const base = useMemo(() => joinUrl(apiBase, `/api/v1/urls/${encodeURIComponent(shortCode)}`), [apiBase, shortCode])

  async function fetchStats(event) {
    event.preventDefault()
    setLoading(true)
    setError('')
    setData(null)
    setAnalytics(null)

    try {
      setData(await request(base))
      if (manageToken.trim()) {
        setAnalytics(await request(`${base}/analytics?days=14`, { 'X-Manage-Token': manageToken.trim() }))
      }
    } catch (err) {
      setError(err.message || 'Unable to fetch stats')
    } finally {
      setLoading(false)
    }
  }

  const maxDaily = analytics ? Math.max(...analytics.daily.map((d) => d.clicks), 1) : 1

  return (
    <section className="card card-padding">
      <div className="card-header">
        <div>
          <h2>Link stats &amp; analytics</h2>
          <p>Look up any short code. Add its manage token to unlock detailed analytics.</p>
        </div>
        <div className="icon-badge">
          <BarChart3 size={16} />
        </div>
      </div>

      <form className="form-grid" onSubmit={fetchStats}>
        <div className="form-row form-row-even">
          <label className="field">
            <span>Short code</span>
            <input
              className="input"
              placeholder="e.g. xA9kQ2m"
              value={shortCode}
              onChange={(e) => setShortCode(e.target.value.trim())}
              required
            />
          </label>
          <label className="field">
            <span>Manage token (optional)</span>
            <input
              className="input"
              type="password"
              placeholder="for detailed analytics"
              value={manageToken}
              onChange={(e) => setManageToken(e.target.value)}
              autoComplete="off"
            />
          </label>
        </div>

        <div className="actions">
          <button className="button button-secondary" type="submit" disabled={loading}>
            {loading ? 'Checking...' : 'Fetch details'}
          </button>
        </div>
      </form>

      {error ? <div className="message message-error">{error}</div> : null}

      {data ? (
        <div className="stats-grid">
          <div className="stat-card">
            <span>Original URL</span>
            <strong className="break-all">{data.originalUrl || data.original_url || 'N/A'}</strong>
          </div>
          <div className="stat-card">
            <span>Short code</span>
            <strong>{data.shortCode || data.short_code || shortCode}</strong>
          </div>
          <div className="stat-card">
            <span>Total clicks</span>
            <strong>{data.clickCount ?? data.click_count ?? 0}</strong>
          </div>
          <div className="stat-card">
            <span>Created</span>
            <strong>{formatDate(data.createdAt || data.created_at)}</strong>
          </div>
          <div className="stat-card">
            <span>Expires</span>
            <strong>{data.expiresAt || data.expires_at ? formatDate(data.expiresAt || data.expires_at) : 'Never'}</strong>
          </div>
          <div className="stat-card">
            <span>Status</span>
            <strong>{(data.isActive ?? data.is_active) === false ? 'Inactive' : 'Active'}</strong>
          </div>
        </div>
      ) : null}

      {analytics ? (
        <div className="analytics">
          <div className="stats-grid">
            <div className="stat-card">
              <span>Clicks (last {analytics.rangeDays} days)</span>
              <strong>{analytics.clicksInRange}</strong>
            </div>
            <div className="stat-card">
              <span>Unique visitors</span>
              <strong>{analytics.uniqueVisitors}</strong>
            </div>
          </div>

          <div className="breakdown">
            <h3>Clicks per day</h3>
            <div className="spark">
              {analytics.daily.map((d) => (
                <div className="spark-col" key={d.day} title={`${d.day}: ${d.clicks}`}>
                  <div className="spark-bar" style={{ height: `${Math.max(3, (d.clicks / maxDaily) * 100)}%` }} />
                </div>
              ))}
            </div>
          </div>

          <div className="breakdown-grid">
            <Breakdown title="Referrers" rows={analytics.referrers} />
            <Breakdown title="Link vs QR scans" rows={analytics.sources} />
            <Breakdown title="Devices" rows={analytics.devices} />
            <Breakdown title="Browsers" rows={analytics.browsers} />
            <Breakdown title="Countries" rows={analytics.countries} />
            <Breakdown title="Operating systems" rows={analytics.operatingSystems} />
          </div>
        </div>
      ) : null}
    </section>
  )
}
