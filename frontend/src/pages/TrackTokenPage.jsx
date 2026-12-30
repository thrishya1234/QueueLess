import { useEffect, useState, useCallback, useRef } from 'react'
import { Search, Ticket, History, ArrowRight } from 'lucide-react'
import { api, getRecentTokens, saveRecentToken } from '../services/api.js'
import TokenPassCard from '../components/TokenPassCard.jsx'
import EmptyState from '../components/EmptyState.jsx'
import LoadingSpinner from '../components/LoadingSpinner.jsx'

export default function TrackTokenPage({ onToast, onNavigate }) {
  const [query, setQuery] = useState('')
  const [activeNumber, setActiveNumber] = useState('')
  const [token, setToken] = useState(null)
  const [loading, setLoading] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState('')
  const [lastUpdated, setLastUpdated] = useState('')
  const [recentTokens, setRecentTokens] = useState(() => getRecentTokens())
  const pollingRef = useRef(null)

  const lookupToken = useCallback(
    async (num, { silent = false } = {}) => {
      const cleaned = (num || '').trim().toUpperCase()
      if (!cleaned) {
        setError('Please enter a token number (e.g. GEN-001).')
        return
      }

      if (!silent) {
        setError('')
        if (activeNumber === cleaned && token) {
          setRefreshing(true)
        } else {
          setLoading(true)
        }
      }

      try {
        const data = await api.getTokenByNumber(cleaned)
        setToken(data.token)
        setActiveNumber(data.token.token_number)
        setError('')
        saveRecentToken(data.token.token_number)
        setRecentTokens(getRecentTokens())
        setLastUpdated(
          new Date().toLocaleTimeString([], {
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
          })
        )
      } catch (err) {
        if (!silent) {
          setToken(null)
          setActiveNumber('')
          setError(err.message)
        }
      } finally {
        if (!silent) {
          setLoading(false)
          setRefreshing(false)
        }
      }
    },
    [activeNumber, token]
  )

  useEffect(() => {
    if (!activeNumber) return
    pollingRef.current = setInterval(() => {
      lookupToken(activeNumber, { silent: true })
    }, 5000)
    return () => clearInterval(pollingRef.current)
  }, [activeNumber, lookupToken])

  const handleSearch = (e) => {
    e.preventDefault()
    lookupToken(query)
  }

  return (
    <div className="page-container narrow">
      <div className="page-header-center">
        <span className="hero-pill">
          <Search size={14} />
          <span>Live Token Lookup</span>
        </span>
        <h1 className="page-title">Track Your Token</h1>
        <p className="page-subtitle">
          Enter your unique token number to check your live position, current serving token,
          and estimated waiting time.
        </p>
      </div>

      <div className="card search-card">
        <form onSubmit={handleSearch} className="track-form">
          <div className="track-input-wrap">
            <Search size={18} className="input-icon" />
            <input
              type="text"
              className="input input-with-icon input-lg"
              placeholder="Enter token number (e.g. GEN-001)"
              value={query}
              onChange={(e) => setQuery(e.target.value.toUpperCase())}
              aria-label="Token number"
            />
          </div>
          <button
            type="submit"
            className="btn btn-primary btn-lg"
            disabled={loading}
          >
            Check Status
            <ArrowRight size={17} />
          </button>
        </form>

        {recentTokens.length > 0 && (
          <div className="recent-tokens">
            <span className="recent-label">
              <History size={13} /> Recent:
            </span>
            <div className="recent-chips">
              {recentTokens.map((t) => (
                <button
                  key={t}
                  type="button"
                  className={`chip ${activeNumber === t ? 'chip-active' : ''}`}
                  onClick={() => {
                    setQuery(t)
                    lookupToken(t)
                  }}
                >
                  {t}
                </button>
              ))}
            </div>
          </div>
        )}

        {error && (
          <div className="form-alert" role="alert" style={{ marginTop: 16 }}>
            {error}
          </div>
        )}
      </div>

      <div className="track-result">
        {loading ? (
          <div className="card">
            <LoadingSpinner label="Searching live queue..." />
          </div>
        ) : token ? (
          <TokenPassCard
            token={token}
            isRefreshing={refreshing}
            lastUpdated={lastUpdated}
            onRefresh={() => lookupToken(token.token_number)}
            onNewToken={() => onNavigate('home')}
          />
        ) : !error ? (
          <div className="card">
            <EmptyState
              icon={Ticket}
              title="Ready to track your turn"
              description="Enter a token number above — like GEN-001 or BNK-002 — to view live queue updates."
              action={
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => onNavigate('home')}
                >
                  Don&apos;t have a token? Generate one
                </button>
              }
            />
          </div>
        ) : null}
      </div>
    </div>
  )
}

