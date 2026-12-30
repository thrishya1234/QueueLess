import { useEffect, useState, useCallback, useRef } from 'react'
import {
  Menu,
  RefreshCw,
  Ticket,
  Clock,
  Radio,
  CheckCircle2,
  SkipForward,
  Play,
  Check,
  Search,
  Plus,
  SlidersHorizontal,
  Save,
  Users,
  Power,
  ListOrdered,
} from 'lucide-react'
import {
  api,
  clearAdminSession,
  formatTime,
  formatWaitLabel,
} from '../services/api.js'
import AdminSidebar from '../components/AdminSidebar.jsx'
import StatusBadge from '../components/StatusBadge.jsx'
import EmptyState from '../components/EmptyState.jsx'
import LoadingSpinner from '../components/LoadingSpinner.jsx'
import Modal from '../components/Modal.jsx'

export default function AdminDashboardPage({
  admin,
  onLogout,
  onBackToSite,
  onToast,
}) {
  const [activeTab, setActiveTab] = useState('overview')
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false)

  const [services, setServices] = useState([])
  const [stats, setStats] = useState(null)
  const [tokens, setTokens] = useState([])
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [lastUpdated, setLastUpdated] = useState('')

  // Filters
  const [serviceFilter, setServiceFilter] = useState('ALL')
  const [statusFilter, setStatusFilter] = useState('ALL')
  const [searchQuery, setSearchQuery] = useState('')

  // Action busy tracker
  const [busyKey, setBusyKey] = useState('')

  // Service editing state
  const [avgDrafts, setAvgDrafts] = useState({})
  const [showAddService, setShowAddService] = useState(false)
  const [newSvc, setNewSvc] = useState({
    service_name: '',
    service_code: '',
    description: '',
    average_service_time: '4',
  })
  const [newSvcError, setNewSvcError] = useState('')

  const pollingRef = useRef(null)

  const handleAuthError = useCallback(
    (err) => {
      if (err?.status === 401) {
        clearAdminSession()
        onToast({
          type: 'error',
          title: 'Session Expired',
          message: 'Please sign in again.',
        })
        onLogout()
        return true
      }
      return false
    },
    [onLogout, onToast]
  )

  const fetchDashboardData = useCallback(
    async ({ silent = false, manual = false } = {}) => {
      if (manual) setRefreshing(true)
      else if (!silent) setLoading(true)

      try {
        const [svcRes, statsRes, tokRes] = await Promise.all([
          api.getServices(true),
          api.getStats(serviceFilter),
          api.adminGetTokens({
            service: serviceFilter,
            status: statusFilter,
            search: searchQuery.trim() || undefined,
          }),
        ])
        const svcList = svcRes.services || []
        setServices(svcList)
        setStats(statsRes)
        setTokens(tokRes.tokens || [])
        setAvgDrafts((prev) => {
          const next = { ...prev }
          for (const s of svcList) {
            if (next[s.id] === undefined) {
              next[s.id] = String(s.average_service_time)
            }
          }
          return next
        })
        setLastUpdated(
          new Date().toLocaleTimeString([], {
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
          })
        )
      } catch (err) {
        if (handleAuthError(err)) return
        if (!silent || manual) {
          onToast({ type: 'error', title: 'Sync Error', message: err.message })
        }
      } finally {
        setLoading(false)
        setRefreshing(false)
      }
    },
    [serviceFilter, statusFilter, searchQuery, handleAuthError, onToast]
  )

  useEffect(() => {
    fetchDashboardData({ silent: false })
  }, [fetchDashboardData])

  // Auto-poll every 5 seconds
  useEffect(() => {
    pollingRef.current = setInterval(() => {
      fetchDashboardData({ silent: true })
    }, 5000)
    return () => clearInterval(pollingRef.current)
  }, [fetchDashboardData])

  const handleCallNext = async (serviceId) => {
    setBusyKey(`next-${serviceId}`)
    try {
      const res = await api.adminCallNext(serviceId)
      onToast({ type: 'success', title: 'Token Called', message: res.message })
      await fetchDashboardData({ silent: true })
    } catch (err) {
      if (handleAuthError(err)) return
      onToast({ type: 'error', title: 'Cannot Call Next', message: err.message })
    } finally {
      setBusyKey('')
    }
  }

  const handleComplete = async (token) => {
    setBusyKey(`complete-${token.id}`)
    try {
      const res = await api.adminCompleteToken(token.id)
      onToast({ type: 'success', title: 'Completed', message: res.message })
      await fetchDashboardData({ silent: true })
    } catch (err) {
      if (handleAuthError(err)) return
      onToast({ type: 'error', title: 'Action Failed', message: err.message })
    } finally {
      setBusyKey('')
    }
  }

  const handleSkip = async (token) => {
    setBusyKey(`skip-${token.id}`)
    try {
      const res = await api.adminSkipToken(token.id)
      onToast({ type: 'info', title: 'Token Skipped', message: res.message })
      await fetchDashboardData({ silent: true })
    } catch (err) {
      if (handleAuthError(err)) return
      onToast({ type: 'error', title: 'Action Failed', message: err.message })
    } finally {
      setBusyKey('')
    }
  }

  const handleSaveAvgTime = async (svc) => {
    const val = Number(avgDrafts[svc.id])
    if (!Number.isInteger(val) || val < 1 || val > 180) {
      onToast({
        type: 'error',
        title: 'Invalid Time',
        message: 'Average service time must be a whole number between 1 and 180 minutes.',
      })
      return
    }
    setBusyKey(`svc-save-${svc.id}`)
    try {
      const res = await api.adminUpdateService(svc.id, { average_service_time: val })
      onToast({
        type: 'success',
        title: 'Service Updated',
        message: `${res.service.service_name} average wait time set to ${val} min. Queue estimates updated.`,
      })
      await fetchDashboardData({ silent: true })
    } catch (err) {
      if (handleAuthError(err)) return
      onToast({ type: 'error', title: 'Update Failed', message: err.message })
    } finally {
      setBusyKey('')
    }
  }

  const handleToggleService = async (svc) => {
    setBusyKey(`svc-toggle-${svc.id}`)
    try {
      const res = await api.adminUpdateService(svc.id, { is_active: !svc.is_active })
      onToast({
        type: 'success',
        title: res.service.is_active ? 'Service Activated' : 'Service Paused',
        message: `${res.service.service_name} is now ${
          res.service.is_active ? 'accepting tokens' : 'paused'
        }.`,
      })
      await fetchDashboardData({ silent: true })
    } catch (err) {
      if (handleAuthError(err)) return
      onToast({ type: 'error', title: 'Update Failed', message: err.message })
    } finally {
      setBusyKey('')
    }
  }

  const handleCreateService = async (e) => {
    e.preventDefault()
    setNewSvcError('')
    const avg = Number(newSvc.average_service_time)
    if (newSvc.service_name.trim().length < 2) {
      setNewSvcError('Service name must be at least 2 characters.')
      return
    }
    if (!/^[A-Za-z0-9]{2,6}$/.test(newSvc.service_code.trim())) {
      setNewSvcError('Service code must be 2–6 letters or numbers (e.g. ECG).')
      return
    }
    if (!Number.isInteger(avg) || avg < 1 || avg > 180) {
      setNewSvcError('Average service time must be between 1 and 180 minutes.')
      return
    }

    setBusyKey('create-svc')
    try {
      const res = await api.adminCreateService({
        service_name: newSvc.service_name.trim(),
        service_code: newSvc.service_code.trim().toUpperCase(),
        description: newSvc.description.trim(),
        average_service_time: avg,
      })
      setShowAddService(false)
      setNewSvc({ service_name: '', service_code: '', description: '', average_service_time: '4' })
      onToast({ type: 'success', title: 'Service Created', message: res.message })
      await fetchDashboardData({ silent: true })
    } catch (err) {
      if (handleAuthError(err)) return
      setNewSvcError(err.message)
    } finally {
      setBusyKey('')
    }
  }

  const handleLogoutClick = async () => {
    try {
      await api.adminLogout()
    } catch {
      // ignore logout API failure
    }
    clearAdminSession()
    onToast({ type: 'info', title: 'Signed Out', message: 'You have been logged out.' })
    onLogout()
  }

  const activeServices = services.filter((s) => s.is_active)

  const renderQueueTable = () => (
    <div className="card table-card">
      <div className="table-toolbar">
        <div className="toolbar-left">
          <div className="search-inline">
            <Search size={16} className="input-icon" />
            <input
              type="text"
              className="input input-with-icon input-sm"
              placeholder="Search token or customer..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>

          <select
            className="input select input-sm toolbar-select"
            value={serviceFilter}
            onChange={(e) => setServiceFilter(e.target.value)}
            aria-label="Filter by service"
          >
            <option value="ALL">All Services</option>
            {services.map((s) => (
              <option key={s.id} value={String(s.id)}>
                {s.service_name} ({s.service_code})
              </option>
            ))}
          </select>
        </div>

        <div className="status-pills">
          {['ALL', 'WAITING', 'SERVING', 'COMPLETED', 'SKIPPED'].map((st) => (
            <button
              key={st}
              type="button"
              className={`pill-btn ${statusFilter === st ? 'active' : ''}`}
              onClick={() => setStatusFilter(st)}
            >
              {st === 'ALL' ? 'All' : st.charAt(0) + st.slice(1).toLowerCase()}
            </button>
          ))}
        </div>
      </div>

      {tokens.length === 0 ? (
        <EmptyState
          icon={ListOrdered}
          title="No tokens match your view"
          description="Generated tokens will appear here automatically. Adjust filters or wait for customers to join the queue."
        />
      ) : (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Token</th>
                <th>Customer</th>
                <th>Service</th>
                <th>Created</th>
                <th>Position</th>
                <th>Est. Wait</th>
                <th>Status</th>
                <th className="text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {tokens.map((t) => (
                <tr key={t.id} className={t.status === 'SERVING' ? 'row-serving' : ''}>
                  <td>
                    <span className="token-cell">{t.token_number}</span>
                  </td>
                  <td>
                    <div className="customer-cell">
                      <span className="customer-name">{t.customer_name}</span>
                      {t.phone && <span className="customer-phone">{t.phone}</span>}
                    </div>
                  </td>
                  <td>
                    <span className="service-cell">
                      <span className="service-code-tag xs">{t.service_code}</span>
                      <span>{t.service}</span>
                    </span>
                  </td>
                  <td className="muted-cell">{formatTime(t.created_at)}</td>
                  <td>
                    {t.status === 'WAITING' ? (
                      <span className="pos-pill">#{t.queue_position}</span>
                    ) : t.status === 'SERVING' ? (
                      <span className="pos-pill serving">Active</span>
                    ) : (
                      <span className="muted-cell">—</span>
                    )}
                  </td>
                  <td>
                    <span className={t.status === 'WAITING' ? 'wait-cell' : 'muted-cell'}>
                      {formatWaitLabel(t.estimated_wait_minutes, t.status)}
                    </span>
                  </td>
                  <td>
                    <StatusBadge status={t.status} />
                  </td>
                  <td className="text-right">
                    <div className="row-actions">
                      {t.status === 'SERVING' && (
                        <>
                          <button
                            type="button"
                            className="btn btn-success btn-xs"
                            onClick={() => handleComplete(t)}
                            disabled={busyKey === `complete-${t.id}`}
                          >
                            <Check size={13} />
                            Complete
                          </button>
                          <button
                            type="button"
                            className="btn btn-warning btn-xs"
                            onClick={() => handleSkip(t)}
                            disabled={busyKey === `skip-${t.id}`}
                          >
                            <SkipForward size={13} />
                            Skip
                          </button>
                        </>
                      )}
                      {t.status === 'WAITING' && (
                        <>
                          <button
                            type="button"
                            className="btn btn-secondary btn-xs"
                            onClick={() => handleComplete(t)}
                            disabled={busyKey === `complete-${t.id}`}
                            title="Mark as completed"
                          >
                            <Check size={13} />
                            Complete
                          </button>
                          <button
                            type="button"
                            className="btn btn-ghost-danger btn-xs"
                            onClick={() => handleSkip(t)}
                            disabled={busyKey === `skip-${t.id}`}
                            title="Skip this token"
                          >
                            <SkipForward size={13} />
                            Skip
                          </button>
                        </>
                      )}
                      {(t.status === 'COMPLETED' || t.status === 'SKIPPED') && (
                        <span className="muted-cell small-text">No actions</span>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )

  return (
    <div className="admin-layout">
      <AdminSidebar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        admin={admin}
        onLogout={handleLogoutClick}
        onBackToSite={onBackToSite}
        mobileOpen={mobileSidebarOpen}
        onCloseMobile={() => setMobileSidebarOpen(false)}
      />

      <div className="admin-main">
        {/* Topbar */}
        <header className="admin-topbar">
          <div className="admin-topbar-left">
            <button
              type="button"
              className="icon-btn mobile-sidebar-trigger"
              onClick={() => setMobileSidebarOpen(true)}
              aria-label="Open menu"
            >
              <Menu size={20} />
            </button>
            <div>
              <h1 className="admin-page-title">
                {activeTab === 'overview'
                  ? 'Queue Dashboard'
                  : activeTab === 'queue'
                    ? 'Live Queue Management'
                    : 'Services & Wait Times'}
              </h1>
              <p className="admin-page-subtitle">
                {activeTab === 'services'
                  ? 'Configure average service durations to automatically update customer estimates.'
                  : 'Monitor and manage customer tokens across every active counter.'}
              </p>
            </div>
          </div>

          <div className="admin-topbar-right">
            <div className="live-pill hide-xs">
              <span className="live-dot" />
              <span>Live 5s{lastUpdated ? ` • ${lastUpdated}` : ''}</span>
            </div>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => fetchDashboardData({ silent: true, manual: true })}
              disabled={refreshing}
            >
              <RefreshCw size={14} className={refreshing ? 'spin' : ''} />
              Refresh Queue
            </button>
          </div>
        </header>

        <main className="admin-content">
          {loading ? (
            <div className="card">
              <LoadingSpinner label="Loading admin dashboard..." />
            </div>
          ) : activeTab === 'services' ? (
            <>
              <div className="section-header-row">
                <div>
                  <h2 className="section-title">Configured Services ({services.length})</h2>
                  <p className="section-desc">
                    Formula: <code>Waiting Time = Customers Ahead × Avg Service Time</code>
                  </p>
                </div>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => {
                    setNewSvcError('')
                    setShowAddService(true)
                  }}
                >
                  <Plus size={15} />
                  Add Service
                </button>
              </div>

              <div className="services-config-grid">
                {services.map((svc) => (
                  <div
                    key={svc.id}
                    className={`card service-config-card ${!svc.is_active ? 'inactive' : ''}`}
                  >
                    <div className="service-config-top">
                      <div>
                        <div className="service-code-row">
                          <span className="service-code-tag">{svc.service_code}</span>
                          <span className={`state-tag ${svc.is_active ? 'on' : 'off'}`}>
                            {svc.is_active ? 'Active' : 'Paused'}
                          </span>
                        </div>
                        <h3 className="service-config-name">{svc.service_name}</h3>
                        {svc.description && (
                          <p className="service-config-desc">{svc.description}</p>
                        )}
                      </div>
                      <button
                        type="button"
                        className={`icon-toggle-btn ${svc.is_active ? 'on' : 'off'}`}
                        onClick={() => handleToggleService(svc)}
                        disabled={busyKey === `svc-toggle-${svc.id}`}
                        title={svc.is_active ? 'Pause service' : 'Activate service'}
                      >
                        <Power size={16} />
                      </button>
                    </div>

                    <div className="service-config-stats">
                      <span>
                        <Users size={14} /> <strong>{svc.waiting_count}</strong> waiting
                      </span>
                      <span>
                        <Radio size={14} /> Serving:{' '}
                        <strong>{svc.current_serving_token || 'None'}</strong>
                      </span>
                      <span>
                        <Clock size={14} /> New wait:{' '}
                        <strong>~{svc.estimated_wait_for_new} min</strong>
                      </span>
                    </div>

                    <div className="service-config-editor">
                      <label htmlFor={`avg-${svc.id}`} className="field-label compact">
                        <SlidersHorizontal size={14} />
                        Avg. Service Time (minutes)
                      </label>
                      <div className="inline-save-row">
                        <input
                          id={`avg-${svc.id}`}
                          type="number"
                          min="1"
                          max="180"
                          className="input input-sm"
                          value={avgDrafts[svc.id] ?? svc.average_service_time}
                          onChange={(e) =>
                            setAvgDrafts((d) => ({ ...d, [svc.id]: e.target.value }))
                          }
                        />
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          onClick={() => handleSaveAvgTime(svc)}
                          disabled={busyKey === `svc-save-${svc.id}`}
                        >
                          <Save size={14} />
                          Save
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </>
          ) : (
            <>
              {/* KPI Stat Cards */}
              {stats && (
                <div className="stats-grid">
                  <div className="stat-card">
                    <div className="stat-icon blue">
                      <Ticket size={20} />
                    </div>
                    <div>
                      <div className="stat-label">Total Tokens Today</div>
                      <div className="stat-value">{stats.total_today}</div>
                    </div>
                  </div>
                  <div className="stat-card">
                    <div className="stat-icon amber">
                      <Clock size={20} />
                    </div>
                    <div>
                      <div className="stat-label">Currently Waiting</div>
                      <div className="stat-value">{stats.waiting}</div>
                    </div>
                  </div>
                  <div className="stat-card">
                    <div className="stat-icon indigo">
                      <Radio size={20} />
                    </div>
                    <div>
                      <div className="stat-label">Currently Serving</div>
                      <div className="stat-value">{stats.serving}</div>
                    </div>
                  </div>
                  <div className="stat-card">
                    <div className="stat-icon emerald">
                      <CheckCircle2 size={20} />
                    </div>
                    <div>
                      <div className="stat-label">Completed</div>
                      <div className="stat-value">{stats.completed}</div>
                    </div>
                  </div>
                  <div className="stat-card">
                    <div className="stat-icon slate">
                      <SkipForward size={20} />
                    </div>
                    <div>
                      <div className="stat-label">Skipped</div>
                      <div className="stat-value">{stats.skipped}</div>
                    </div>
                  </div>
                </div>
              )}

              {/* Service Queue Control Desk */}
              {activeTab === 'overview' && (
                <section className="section-block">
                  <div className="section-header-row">
                    <div>
                      <h2 className="section-title">Counter Controls</h2>
                      <p className="section-desc">
                        One customer per service can be actively served at a time.
                      </p>
                    </div>
                  </div>

                  {activeServices.length === 0 ? (
                    <div className="card">
                      <EmptyState
                        icon={SlidersHorizontal}
                        title="No active services"
                        description="Enable a service in Services & Timing to start calling tokens."
                      />
                    </div>
                  ) : (
                    <div className="counter-grid">
                      {activeServices.map((svc) => {
                        const servingToken = tokens.find(
                          (t) => t.service_id === svc.id && t.status === 'SERVING'
                        )
                        const hasServing = Boolean(svc.current_serving_token)
                        const canCallNext = !hasServing && svc.waiting_count > 0

                        return (
                          <div key={svc.id} className="counter-card">
                            <div className="counter-card-head">
                              <div>
                                <span className="service-code-tag">{svc.service_code}</span>
                                <h3 className="counter-name">{svc.service_name}</h3>
                              </div>
                              <span className="counter-avg">
                                {svc.average_service_time} min/avg
                              </span>
                            </div>

                            <div className={`counter-serving-box ${hasServing ? 'active' : ''}`}>
                              <div className="counter-serving-label">
                                {hasServing ? 'Now Serving' : 'Counter Idle'}
                              </div>
                              <div className="counter-serving-value">
                                {svc.current_serving_token || '—'}
                              </div>
                              <div className="counter-waiting-meta">
                                {svc.waiting_count} waiting • ~{svc.estimated_wait_for_new} min est.
                              </div>
                            </div>

                            <div className="counter-actions">
                              {hasServing ? (
                                <>
                                  <button
                                    type="button"
                                    className="btn btn-success btn-sm"
                                    disabled={!servingToken || busyKey === `complete-${servingToken?.id}`}
                                    onClick={() => servingToken && handleComplete(servingToken)}
                                  >
                                    <Check size={15} />
                                    Mark Completed
                                  </button>
                                  <button
                                    type="button"
                                    className="btn btn-warning btn-sm"
                                    disabled={!servingToken || busyKey === `skip-${servingToken?.id}`}
                                    onClick={() => servingToken && handleSkip(servingToken)}
                                  >
                                    <SkipForward size={15} />
                                    Skip Token
                                  </button>
                                </>
                              ) : (
                                <button
                                  type="button"
                                  className="btn btn-primary btn-sm btn-block"
                                  disabled={!canCallNext || busyKey === `next-${svc.id}`}
                                  onClick={() => handleCallNext(svc.id)}
                                >
                                  <Play size={14} />
                                  {busyKey === `next-${svc.id}`
                                    ? 'Calling...'
                                    : canCallNext
                                      ? 'Call Next Token'
                                      : 'Queue Empty'}
                                </button>
                              )}
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  )}
                </section>
              )}

              {/* Live Queue Table */}
              <section className="section-block">
                <div className="section-header-row">
                  <div>
                    <h2 className="section-title">Live Queue Table</h2>
                    <p className="section-desc">
                      Showing {tokens.length} token{tokens.length === 1 ? '' : 's'}
                      {serviceFilter !== 'ALL' ? ' for selected service' : ' across all services'}
                    </p>
                  </div>
                </div>
                {renderQueueTable()}
              </section>
            </>
          )}
        </main>
      </div>

      {/* Add Service Modal */}
      <Modal
        isOpen={showAddService}
        title="Add New Service"
        subtitle="Create a new service queue with its own token prefix and average service time."
        onClose={() => setShowAddService(false)}
      >
        <form className="form" onSubmit={handleCreateService} noValidate>
          {newSvcError && (
            <div className="form-alert" role="alert">
              {newSvcError}
            </div>
          )}

          <div className="field">
            <label htmlFor="new-svc-name" className="field-label">
              Service Name <span className="required">*</span>
            </label>
            <input
              id="new-svc-name"
              type="text"
              className="input"
              placeholder="e.g. Cardiology Desk"
              value={newSvc.service_name}
              onChange={(e) => setNewSvc((s) => ({ ...s, service_name: e.target.value }))}
              required
            />
          </div>

          <div className="form-row-2">
            <div className="field">
              <label htmlFor="new-svc-code" className="field-label">
                Token Prefix <span className="required">*</span>
              </label>
              <input
                id="new-svc-code"
                type="text"
                className="input"
                placeholder="e.g. CRD"
                maxLength={6}
                value={newSvc.service_code}
                onChange={(e) =>
                  setNewSvc((s) => ({ ...s, service_code: e.target.value.toUpperCase() }))
                }
                required
              />
            </div>

            <div className="field">
              <label htmlFor="new-svc-avg" className="field-label">
                Avg Time (min) <span className="required">*</span>
              </label>
              <input
                id="new-svc-avg"
                type="number"
                min="1"
                max="180"
                className="input"
                value={newSvc.average_service_time}
                onChange={(e) =>
                  setNewSvc((s) => ({ ...s, average_service_time: e.target.value }))
                }
                required
              />
            </div>
          </div>

          <div className="field">
            <label htmlFor="new-svc-desc" className="field-label">
              Description <span className="optional">(Optional)</span>
            </label>
            <input
              id="new-svc-desc"
              type="text"
              className="input"
              placeholder="Short summary for customers"
              value={newSvc.description}
              onChange={(e) => setNewSvc((s) => ({ ...s, description: e.target.value }))}
              maxLength={240}
            />
          </div>

          <div className="modal-actions">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setShowAddService(false)}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="btn btn-primary btn-sm"
              disabled={busyKey === 'create-svc'}
            >
              {busyKey === 'create-svc' ? 'Creating...' : 'Create Service'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  )
}

