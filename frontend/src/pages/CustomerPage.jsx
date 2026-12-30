import { useEffect, useState, useCallback, useRef } from 'react'
import {
  Ticket,
  User,
  Phone,
  Building2,
  ArrowRight,
  Clock,
  Users,
  Radio,
  Sparkles,
  Search,
} from 'lucide-react'
import { api, saveRecentToken } from '../services/api.js'
import TokenPassCard from '../components/TokenPassCard.jsx'
import LoadingSpinner from '../components/LoadingSpinner.jsx'
import EmptyState from '../components/EmptyState.jsx'

export default function CustomerPage({ onToast, onNavigate }) {
  const [services, setServices] = useState([])
  const [loadingServices, setLoadingServices] = useState(true)
  const [selectedServiceId, setSelectedServiceId] = useState('')
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [formError, setFormError] = useState('')

  const [generatedToken, setGeneratedToken] = useState(null)
  const [refreshingToken, setRefreshingToken] = useState(false)
  const [lastUpdated, setLastUpdated] = useState('')
  const pollingRef = useRef(null)

  const fetchServices = useCallback(async (silent = false) => {
    if (!silent) setLoadingServices(true)
    try {
      const data = await api.getServices(false)
      const list = data.services || []
      setServices(list)
      setSelectedServiceId((prev) => {
        if (prev && list.some((s) => String(s.id) === String(prev))) return prev
        return list.length > 0 ? String(list[0].id) : ''
      })
    } catch (err) {
      if (!silent) {
        onToast({ type: 'error', title: 'Connection Error', message: err.message })
      }
    } finally {
      if (!silent) setLoadingServices(false)
    }
  }, [onToast])

  const refreshActiveToken = useCallback(
    async (tokenNumber, silent = false) => {
      if (!tokenNumber) return
      if (!silent) setRefreshingToken(true)
      try {
        const data = await api.getTokenByNumber(tokenNumber)
        setGeneratedToken(data.token)
        setLastUpdated(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }))
      } catch (err) {
        if (!silent) {
          onToast({ type: 'error', title: 'Refresh Failed', message: err.message })
        }
      } finally {
        if (!silent) setRefreshingToken(false)
      }
    },
    [onToast]
  )

  useEffect(() => {
    fetchServices(false)
  }, [fetchServices])

  // Poll every 5 seconds for service wait times & active generated token
  useEffect(() => {
    pollingRef.current = setInterval(() => {
      fetchServices(true)
      if (generatedToken?.token_number) {
        refreshActiveToken(generatedToken.token_number, true)
      }
    }, 5000)
    return () => clearInterval(pollingRef.current)
  }, [fetchServices, generatedToken?.token_number, refreshActiveToken])

  const selectedService = services.find((s) => String(s.id) === String(selectedServiceId))

  const handleSubmit = async (e) => {
    e.preventDefault()
    setFormError('')

    const trimmedName = name.trim()
    const trimmedPhone = phone.trim()

    if (trimmedName.length < 2) {
      setFormError('Please enter your full name (at least 2 characters).')
      return
    }
    if (!selectedServiceId) {
      setFormError('Please select a service.')
      return
    }
    if (trimmedPhone && !/^[0-9+\-\s()]{6,20}$/.test(trimmedPhone)) {
      setFormError('Please enter a valid phone number or leave it blank.')
      return
    }

    setSubmitting(true)
    try {
      const data = await api.createToken({
        name: trimmedName,
        phone: trimmedPhone || undefined,
        service_id: Number(selectedServiceId),
      })
      setGeneratedToken(data.token)
      saveRecentToken(data.token.token_number)
      setLastUpdated(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }))
      setName('')
      setPhone('')
      fetchServices(true)
      onToast({
        type: 'success',
        title: 'Token Generated',
        message: `Your token is ${data.token.token_number} for ${data.token.service}.`,
      })
    } catch (err) {
      setFormError(err.message)
      onToast({ type: 'error', title: 'Could Not Generate Token', message: err.message })
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="page-container">
      {/* Hero Section */}
      <section className="hero">
        <div className="hero-pill">
          <Sparkles size={14} />
          <span>Smart Queue Management • Real-Time Estimates</span>
        </div>
        <h1 className="hero-title">
          Skip the waiting line.
          <br />
          <span>Get your digital token instantly.</span>
        </h1>
        <p className="hero-subtitle">
          Choose your service, receive a live queue token, and track your estimated waiting time
          from anywhere — no standing in crowded hallways.
        </p>
      </section>

      <div className="customer-grid">
        {/* Left: Form or Token Pass */}
        <div className="customer-primary">
          {generatedToken ? (
            <TokenPassCard
              token={generatedToken}
              isRefreshing={refreshingToken}
              lastUpdated={lastUpdated}
              onRefresh={() => refreshActiveToken(generatedToken.token_number, false)}
              onNewToken={() => setGeneratedToken(null)}
            />
          ) : (
            <div className="card form-card">
              <div className="card-header">
                <div>
                  <h2 className="card-title">Generate a Token</h2>
                  <p className="card-subtitle">
                    Enter your details below to join the digital queue.
                  </p>
                </div>
                <span className="card-icon-badge">
                  <Ticket size={20} />
                </span>
              </div>

              {loadingServices ? (
                <LoadingSpinner label="Loading available services..." />
              ) : services.length === 0 ? (
                <EmptyState
                  icon={Building2}
                  title="No active services available"
                  description="All service counters are currently paused. Please check back shortly."
                />
              ) : (
                <form className="form" onSubmit={handleSubmit} noValidate>
                  {formError && (
                    <div className="form-alert" role="alert">
                      {formError}
                    </div>
                  )}

                  <div className="field">
                    <label htmlFor="service-select" className="field-label">
                      <Building2 size={15} />
                      Select Service <span className="required">*</span>
                    </label>
                    <select
                      id="service-select"
                      className="input select"
                      value={selectedServiceId}
                      onChange={(e) => setSelectedServiceId(e.target.value)}
                      required
                    >
                      {services.map((svc) => (
                        <option key={svc.id} value={svc.id}>
                          {svc.service_name} ({svc.service_code}) — ~{svc.estimated_wait_for_new} min est. wait
                        </option>
                      ))}
                    </select>
                    {selectedService && (
                      <div className="service-hint">
                        <span>
                          <Users size={13} /> {selectedService.waiting_count} waiting
                        </span>
                        <span>
                          <Radio size={13} /> Serving:{' '}
                          <strong>{selectedService.current_serving_token || 'None'}</strong>
                        </span>
                        <span>
                          <Clock size={13} /> Avg {selectedService.average_service_time} min/customer
                        </span>
                      </div>
                    )}
                  </div>

                  <div className="field">
                    <label htmlFor="customer-name" className="field-label">
                      <User size={15} />
                      Full Name <span className="required">*</span>
                    </label>
                    <input
                      id="customer-name"
                      type="text"
                      className="input"
                      placeholder="e.g. Priya Sharma"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      maxLength={100}
                      autoComplete="name"
                      required
                    />
                  </div>

                  <div className="field">
                    <label htmlFor="customer-phone" className="field-label">
                      <Phone size={15} />
                      Phone Number <span className="optional">(Optional)</span>
                    </label>
                    <input
                      id="customer-phone"
                      type="tel"
                      className="input"
                      placeholder="e.g. +91 98765 43210"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      maxLength={20}
                      autoComplete="tel"
                    />
                    <span className="field-help">
                      Kept private and never shown on public displays.
                    </span>
                  </div>

                  <button
                    type="submit"
                    className="btn btn-primary btn-lg btn-block"
                    disabled={submitting}
                  >
                    {submitting ? (
                      <>
                        <span className="spinner spinner-light" />
                        Generating Token...
                      </>
                    ) : (
                      <>
                        Generate Token
                        <ArrowRight size={18} />
                      </>
                    )}
                  </button>
                </form>
              )}

              <div className="form-card-footer">
                <span>Already have a token?</span>
                <button
                  type="button"
                  className="link-btn"
                  onClick={() => onNavigate('track')}
                >
                  <Search size={14} />
                  Track your token status
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Right: Live Service Snapshot */}
        <aside className="customer-aside">
          <div className="card">
            <div className="card-header compact">
              <div>
                <h3 className="card-title sm">Live Service Queues</h3>
                <p className="card-subtitle xs">Estimated wait times update every 5s</p>
              </div>
              <span className="live-pill">
                <span className="live-dot" />
                Live
              </span>
            </div>

            {loadingServices ? (
              <LoadingSpinner label="Checking queues..." size="sm" />
            ) : services.length === 0 ? (
              <p className="muted-text">No active queues right now.</p>
            ) : (
              <div className="service-mini-list">
                {services.map((svc) => {
                  const selected = String(svc.id) === String(selectedServiceId)
                  return (
                    <button
                      key={svc.id}
                      type="button"
                      className={`service-mini-card ${selected ? 'selected' : ''}`}
                      onClick={() => {
                        setSelectedServiceId(String(svc.id))
                        if (generatedToken) setGeneratedToken(null)
                      }}
                    >
                      <div className="service-mini-top">
                        <div>
                          <span className="service-code-tag">{svc.service_code}</span>
                          <div className="service-mini-name">{svc.service_name}</div>
                        </div>
                        <div className="service-mini-wait">
                          <strong>~{svc.estimated_wait_for_new} min</strong>
                          <span>est. wait</span>
                        </div>
                      </div>
                      <div className="service-mini-meta">
                        <span>
                          Serving:{' '}
                          <strong>{svc.current_serving_token || '—'}</strong>
                        </span>
                        <span>
                          <strong>{svc.waiting_count}</strong> waiting
                        </span>
                      </div>
                    </button>
                  )
                })}
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>
  )
}

