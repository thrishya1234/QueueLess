import {
  Copy,
  Check,
  Clock,
  Users,
  Radio,
  CalendarClock,
  RefreshCw,
  Building2,
  CheckCircle2,
  AlertTriangle,
  Plus,
} from 'lucide-react'
import { useState } from 'react'
import StatusBadge from './StatusBadge.jsx'
import { formatDateTime } from '../services/api.js'

const STEPS = ['WAITING', 'SERVING', 'COMPLETED']

export default function TokenPassCard({
  token,
  onRefresh,
  isRefreshing,
  onNewToken,
  lastUpdated,
}) {
  const [copied, setCopied] = useState(false)

  if (!token) return null

  const copyToken = async () => {
    try {
      await navigator.clipboard.writeText(token.token_number)
      setCopied(true)
      setTimeout(() => setCopied(false), 1800)
    } catch {
      // Clipboard may be unavailable on non-HTTPS origins
    }
  }

  const currentStepIdx = STEPS.indexOf(token.status)

  return (
    <div className={`pass-card pass-status-${token.status.toLowerCase()}`}>
      <div className="pass-header">
        <div>
          <div className="pass-eyebrow">
            <Building2 size={14} />
            <span>{token.service}</span>
          </div>
          <div className="pass-number-row">
            <h2 className="pass-number">{token.token_number}</h2>
            <button
              type="button"
              className="copy-pill"
              onClick={copyToken}
              title="Copy token number"
            >
              {copied ? <Check size={14} /> : <Copy size={14} />}
              {copied ? 'Copied' : 'Copy'}
            </button>
          </div>
          <p className="pass-customer">Issued to <strong>{token.customer_name}</strong></p>
        </div>
        <StatusBadge status={token.status} />
      </div>

      {token.status === 'SERVING' && (
        <div className="pass-alert pass-alert-serving">
          <Radio size={18} />
          <div>
            <strong>It&apos;s your turn!</strong> Please proceed to the{' '}
            <strong>{token.service}</strong> counter now.
          </div>
        </div>
      )}

      {token.status === 'COMPLETED' && (
        <div className="pass-alert pass-alert-completed">
          <CheckCircle2 size={18} />
          <div>
            <strong>Service completed.</strong> Thank you for using QueueLess.
          </div>
        </div>
      )}

      {token.status === 'SKIPPED' && (
        <div className="pass-alert pass-alert-skipped">
          <AlertTriangle size={18} />
          <div>
            <strong>This token was skipped.</strong> Please check with the service desk or generate a new token.
          </div>
        </div>
      )}

      <div className="pass-metrics">
        <div className="pass-metric">
          <div className="pass-metric-label">
            <Radio size={14} />
            Current Serving
          </div>
          <div className="pass-metric-value">
            {token.current_serving_token || 'None yet'}
          </div>
        </div>

        <div className="pass-metric">
          <div className="pass-metric-label">
            <Users size={14} />
            Customers Ahead
          </div>
          <div className="pass-metric-value">
            {token.status === 'WAITING'
              ? token.customers_ahead
              : token.status === 'SERVING'
                ? '0'
                : '—'}
          </div>
        </div>

        <div className="pass-metric pass-metric-highlight">
          <div className="pass-metric-label">
            <Clock size={14} />
            Est. Wait Time
          </div>
          <div className="pass-metric-value">
            {token.status === 'WAITING'
              ? token.estimated_wait_minutes === 0
                ? '0 min (Next up)'
                : `~${token.estimated_wait_minutes} min`
              : token.status === 'SERVING'
                ? 'Now'
                : '—'}
          </div>
          {token.status === 'WAITING' && (
            <div className="pass-metric-note">
              Estimate • {token.average_service_time} min/customer
            </div>
          )}
        </div>

        <div className="pass-metric">
          <div className="pass-metric-label">
            <CalendarClock size={14} />
            Created At
          </div>
          <div className="pass-metric-value pass-metric-sm">
            {formatDateTime(token.created_at)}
          </div>
        </div>
      </div>

      {token.status !== 'SKIPPED' && (
        <div className="pass-progress">
          {STEPS.map((step, i) => {
            const done = currentStepIdx > i || (token.status === 'COMPLETED' && i === 2)
            const active = currentStepIdx === i && token.status !== 'COMPLETED'
            return (
              <div
                key={step}
                className={`progress-step ${done ? 'done' : ''} ${active ? 'active' : ''}`}
              >
                <div className="progress-dot">{done ? <Check size={12} /> : i + 1}</div>
                <span className="progress-label">
                  {step === 'WAITING'
                    ? 'Waiting'
                    : step === 'SERVING'
                      ? 'Now Serving'
                      : 'Completed'}
                </span>
              </div>
            )
          })}
        </div>
      )}

      <div className="pass-footer">
        <div className="live-indicator">
          <span className="live-dot" />
          <span>
            Auto-updates every 5s
            {lastUpdated ? ` • Synced ${lastUpdated}` : ''}
          </span>
        </div>
        <div className="pass-actions">
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={onRefresh}
            disabled={isRefreshing}
          >
            <RefreshCw size={14} className={isRefreshing ? 'spin' : ''} />
            Refresh
          </button>
          {onNewToken && (
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={onNewToken}
            >
              <Plus size={14} />
              New Token
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

