import { useState } from 'react'
import { ShieldCheck, Lock, User, ArrowRight, Eye, EyeOff } from 'lucide-react'
import { api, setAdminSession } from '../services/api.js'

export default function AdminLoginPage({ onLoginSuccess, onToast }) {
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')

  const handleSubmit = async (e) => {
    e.preventDefault()
    setError('')
    if (!username.trim() || !password) {
      setError('Please enter both username and password.')
      return
    }

    setSubmitting(true)
    try {
      const data = await api.adminLogin(username.trim(), password)
      setAdminSession(data.token, data.admin)
      onToast({
        type: 'success',
        title: 'Welcome Back',
        message: `Signed in as ${data.admin.full_name}.`,
      })
      onLoginSuccess(data.admin)
    } catch (err) {
      setError(err.message)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="auth-container">
      <div className="card auth-card">
        <div className="auth-icon-wrap">
          <ShieldCheck size={28} strokeWidth={2} />
        </div>
        <h1 className="auth-title">Admin Portal</h1>
        <p className="auth-subtitle">
          Sign in to manage queues, call tokens, and configure service waiting times.
        </p>

        <form className="form" onSubmit={handleSubmit} noValidate>
          {error && (
            <div className="form-alert" role="alert">
              {error}
            </div>
          )}

          <div className="field">
            <label htmlFor="admin-username" className="field-label">
              <User size={15} />
              Username
            </label>
            <input
              id="admin-username"
              type="text"
              className="input"
              placeholder="Enter admin username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              autoComplete="username"
              required
            />
          </div>

          <div className="field">
            <label htmlFor="admin-password" className="field-label">
              <Lock size={15} />
              Password
            </label>
            <div className="password-wrap">
              <input
                id="admin-password"
                type={showPassword ? 'text' : 'password'}
                className="input"
                placeholder="Enter password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="current-password"
                required
              />
              <button
                type="button"
                className="password-toggle"
                onClick={() => setShowPassword((s) => !s)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
              >
                {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </div>

          <button
            type="submit"
            className="btn btn-primary btn-lg btn-block"
            disabled={submitting}
          >
            {submitting ? (
              <>
                <span className="spinner spinner-light" />
                Signing In...
              </>
            ) : (
              <>
                Sign In to Dashboard
                <ArrowRight size={17} />
              </>
            )}
          </button>
        </form>

        <div className="auth-hint">
          Default credentials are configured via <code>ADMIN_USERNAME</code> and{' '}
          <code>ADMIN_PASSWORD</code> environment variables.
        </div>
      </div>
    </div>
  )
}

