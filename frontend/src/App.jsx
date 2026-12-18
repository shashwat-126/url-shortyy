import { Link2, ShieldCheck, Sparkles, BarChart3 } from 'lucide-react'
import { useState } from 'react'
import FormCard from './components/FormCard'
import StatsCard from './components/StatsCard'

const API_BASE = import.meta.env.VITE_API_BASE_URL || ''
const APP_NAME = import.meta.env.VITE_APP_NAME || 'Shortyy'

export default function App() {
  const [created, setCreated] = useState(null)

  return (
    <div className="page-shell">
      <div className="background-glow background-glow-left" />
      <div className="background-glow background-glow-right" />

      <header className="site-header container">
        <div className="brand">
          <div className="brand-icon">
            <Link2 size={18} />
          </div>
          <div>
            <div className="brand-name">{APP_NAME}</div>
            <div className="brand-subtitle">Fast links. </div>
          </div>
        </div>

        <div className="header-badges">
          <span className="chip"><ShieldCheck size={14} />Safe redirects</span>
          <span className="chip"><BarChart3 size={14} />Live analytics</span>
        </div>
      </header>

      <main className="container hero-layout">
        <section className="hero-copy card">
          <div className="eyebrow">
            <Sparkles size={14} />
            URL shortener
          </div>

          <h1>
            Build short links that look real,
            <span className="gradient-text"> feel fast,</span> and are easy to share.
          </h1>

          <p>
            Shortyy gives you a simple UI on top of your distributed backend.
            Create branded short links, copy them instantly, and inspect stats
            with a clean interface that feels polished instead of overdesigned.
          </p>

          <div className="hero-points">
            <div className="info-pill">Custom alias &amp; expiry</div>
            <div className="info-pill">QR codes with scan tracking</div>
            <div className="info-pill">Cached, load-balanced redirects</div>
          </div>

          {created?.shortUrl ? (
            <div className="latest-link">
              <div className="latest-label">Latest short link</div>
              <a href={created.shortUrl} target="_blank" rel="noreferrer">{created.shortUrl}</a>
            </div>
          ) : null}
        </section>

        <section className="stack-layout">
          <FormCard apiBase={API_BASE} created={created} setCreated={setCreated} />
          <StatsCard apiBase={API_BASE} created={created} />
        </section>
      </main>
    </div>
  )
}
