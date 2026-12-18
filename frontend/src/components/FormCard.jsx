import { useMemo, useState } from 'react'
import { Copy, Sparkles, Check, Download, KeyRound } from 'lucide-react'

function joinUrl(base, path) {
  return `${(base || '').replace(/\/$/, '')}${path}`
}

export default function FormCard({ apiBase, created, setCreated }) {
  const [originalUrl, setOriginalUrl] = useState('')
  const [customAlias, setCustomAlias] = useState('')
  const [redirectType, setRedirectType] = useState('302')
  const [expiresInDays, setExpiresInDays] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [copied, setCopied] = useState('')

  const endpoint = useMemo(() => joinUrl(apiBase, '/api/v1/urls'), [apiBase])

  async function onSubmit(event) {
    event.preventDefault()
    setLoading(true)
    setError('')
    setCreated(null)
    setCopied('')

    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          originalUrl,
          redirectType: Number(redirectType),
          customAlias: customAlias.trim() || undefined,
          expiresInDays: expiresInDays ? Number(expiresInDays) : undefined
        })
      })

      const text = await response.text()
      let data = {}
      try {
        data = text ? JSON.parse(text) : {}
      } catch {
        throw new Error(`Invalid server response: ${text.slice(0, 160)}`)
      }

      if (!response.ok) {
        throw new Error(data.error || data.message || `Request failed with status ${response.status}`)
      }

      const payload = data.data || data
      if (!payload.shortUrl) throw new Error('shortUrl missing in API response')

      setCreated({
        shortUrl: payload.shortUrl,
        shortCode: payload.shortCode || '',
        originalUrl: payload.originalUrl || originalUrl,
        redirectType: payload.redirectType || redirectType,
        qrUrl: payload.qrUrl || joinUrl(apiBase, `/api/v1/urls/${payload.shortCode}/qr`),
        expiresAt: payload.expiresAt || null,
        manageToken: payload.manageToken || ''
      })
    } catch (err) {
      setError(err.message || 'Failed to shorten URL')
    } finally {
      setLoading(false)
    }
  }

  async function copy(value, label) {
    if (!value) return
    await navigator.clipboard.writeText(value)
    setCopied(label)
    setTimeout(() => setCopied(''), 1800)
  }

  const qr = (params) => (created?.qrUrl ? `${created.qrUrl}?${params}` : '')

  return (
    <section className="card card-padding">
      <div className="card-header">
        <div>
          <h2>Create a short link</h2>
          <p>Paste a URL, optionally choose an alias or expiry, and get a link plus a QR code.</p>
        </div>
      </div>

      <form className="form-grid" onSubmit={onSubmit}>
        <label className="field">
          <span>Long URL</span>
          <input
            className="input"
            type="url"
            placeholder="https://example.com/really/long/page"
            value={originalUrl}
            onChange={(e) => setOriginalUrl(e.target.value)}
            required
          />
        </label>

        <div className="form-row form-row-3">
          <label className="field">
            <span>Custom alias</span>
            <input
              className="input"
              type="text"
              placeholder="optional, e.g. resume"
              value={customAlias}
              onChange={(e) => setCustomAlias(e.target.value)}
              maxLength={32}
            />
          </label>

          <label className="field field-compact">
            <span>Expires</span>
            <select className="input" value={expiresInDays} onChange={(e) => setExpiresInDays(e.target.value)}>
              <option value="">Never</option>
              <option value="1">1 day</option>
              <option value="7">7 days</option>
              <option value="30">30 days</option>
              <option value="365">1 year</option>
            </select>
          </label>

          <label className="field field-compact">
            <span>Redirect</span>
            <select className="input" value={redirectType} onChange={(e) => setRedirectType(e.target.value)}>
              <option value="302">302</option>
              <option value="301">301</option>
            </select>
          </label>
        </div>

        <div className="actions">
          <button className="button button-primary" type="submit" disabled={loading}>
            <Sparkles size={16} />
            {loading ? 'Creating...' : 'Shorten URL'}
          </button>
        </div>
      </form>

      {error ? <div className="message message-error">{error}</div> : null}

      {created?.shortUrl ? (
        <div className="result-box">
          <div className="result-label">Your short link is ready</div>
          <a className="result-link" href={created.shortUrl} target="_blank" rel="noreferrer">{created.shortUrl}</a>
          <div className="result-meta">
            <span>Alias: {created.shortCode || 'generated'}</span>
            <span>Redirect: {created.redirectType}</span>
            {created.expiresAt ? <span>Expires: {new Date(created.expiresAt).toLocaleDateString()}</span> : null}
          </div>

          <div className="qr-row">
            <img className="qr-image" src={qr('size=240')} alt={`QR code for ${created.shortUrl}`} width="132" height="132" />
            <div className="qr-actions">
              <div className="result-label">QR code (scans are tracked separately)</div>
              <a className="button button-secondary" href={qr('size=1024&download=1')}>
                <Download size={16} /> PNG
              </a>
              <a className="button button-secondary" href={qr('format=svg&download=1')}>
                <Download size={16} /> SVG
              </a>
            </div>
          </div>

          <div className="actions">
            <button className="button button-success" type="button" onClick={() => copy(created.shortUrl, 'link')}>
              {copied === 'link' ? <Check size={16} /> : <Copy size={16} />}
              {copied === 'link' ? 'Copied' : 'Copy link'}
            </button>
            {created.manageToken ? (
              <button className="button button-secondary" type="button" onClick={() => copy(created.manageToken, 'token')}>
                {copied === 'token' ? <Check size={16} /> : <KeyRound size={16} />}
                {copied === 'token' ? 'Copied' : 'Copy manage token'}
              </button>
            ) : null}
          </div>
          {created.manageToken ? (
            <div className="message message-note">
              Save your manage token now. It is shown only once and is needed to view analytics, edit or delete this link.
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  )
}
