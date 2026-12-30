import { useEffect, useState, useCallback } from 'react'
import { Monitor, Radio, Clock, Users, RefreshCw } from 'lucide-react'
import { api } from '../services/api.js'
import LoadingSpinner from '../components/LoadingSpinner.jsx'
import EmptyState from '../components/EmptyState.jsx'

export default function DisplayBoardPage() {
  const [services, setServices] = useState([])
  const [stats, setStats] = useState(null)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [lastUpdated, setLastUpdated] = useState('')

  const fetchData = useCallback(async (silent = false) => {
    if (!silent) setLoading(true)
    else setRefreshing(true)
    try {
      const [svcRes, statsRes] = await Promise.all([
        api.getServices(false),
        api.getStats(),
      ])
      setServices(svcRes.services || [])
      setStats(statsRes)
      setLastUpdated(
        new Date().toLocaleTimeString([], {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        })
      )
    } catch {
      // keep previous state on transient network glitch
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }, [])

  useEffect(() => {
    fetchData(false)
    const id = setInterval(() => fetchData(true), 5000)
    return () => clearInterval(id)
  }, [fetchData])

  return (
    <div className="page-container">
      <div className="board-header">
        <div>
          <span className="hero-pill">
            <Monitor size={14} />
            <span>Public Queue Monitor</span>
          </span>
          <h1 className="page-title" style={{ marginTop: 10 }}>
            Live Serving Board
          </h1>
          <p className="page-subtitle">
            Real-time token status across all active service counters.
          </p>
        </div>

        <div className="board-header-right">
          <div className="live-pill">
            <span className="live-dot" />
            <span>Auto-refresh 5s{lastUpdated ? ` • ${lastUpdated}` : ''}</span>
          </div>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => fetchData(true)}
            disabled={refreshing}
          >
            <RefreshCw size={14} className={refreshing ? 'spin' : ''} />
            Refresh
          </button>
        </div>
      </div>

      {stats && (
        <div className="board-summary-strip">
          <div>
            <span>Active Waiting</span>
            <strong>{stats.waiting}</strong>
          </div>
          <div>
            <span>Now Serving</span>
            <strong>{stats.serving}</strong>
          </div>
          <div>
            <span>Completed Today</span>
            <strong>{stats.completed}</strong>
          </div>
          <div>
            <span>Total Tokens Today</span>
            <strong>{stats.total_today}</strong>
          </div>
        </div>
      )}

      {loading ? (
        <div className="card">
          <LoadingSpinner label="Loading live display board..." />
        </div>
      ) : services.length === 0 ? (
        <div className="card">
          <EmptyState
            icon={Monitor}
            title="No active counters"
            description="Service counters will appear here when activated by an administrator."
          />
        </div>
      ) : (
        <div className="board-grid">
          {services.map((svc) => (
            <div key={svc.id} className="board-card">
              <div className="board-card-top">
                <div>
                  <span className="service-code-tag">{svc.service_code}</span>
                  <h2 className="board-service-name">{svc.service_name}</h2>
                </div>
                <div className="board-wait-badge">
                  <Clock size={13} />
                  <span>~{svc.estimated_wait_for_new} min est.</span>
                </div>
              </div>

              <div className={`board-now-serving ${svc.current_serving_token ? 'active' : ''}`}>
                <div className="board-now-label">
                  <Radio size={14} />
                  <span>NOW SERVING</span>
                </div>
                <div className="board-now-token">
                  {svc.current_serving_token || 'IDLE'}
                </div>
              </div>

              <div className="board-next-section">
                <div className="board-next-header">
                  <span>Next in Queue</span>
                  <span className="board-waiting-count">
                    <Users size={13} /> {svc.waiting_count} waiting
                  </span>
                </div>

                {svc.next_tokens && svc.next_tokens.length > 0 ? (
                  <div className="board-next-list">
                    {svc.next_tokens.map((nt, idx) => (
                      <div key={nt.token_number} className="board-next-item">
                        <span className="board-next-pos">#{idx + 1}</span>
                        <span className="board-next-token">{nt.token_number}</span>
                        <span className="board-next-name">{nt.customer_name}</span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="board-next-empty">No customers waiting</div>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

