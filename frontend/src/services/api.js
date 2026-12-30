const API_BASE = import.meta.env.VITE_API_BASE_URL || '/api'
const ADMIN_TOKEN_KEY = 'queueless_admin_token'
const ADMIN_USER_KEY = 'queueless_admin_user'
const RECENT_TOKENS_KEY = 'queueless_recent_tokens'

export function getAdminToken() {
  return localStorage.getItem(ADMIN_TOKEN_KEY)
}

export function getStoredAdmin() {
  try {
    const raw = localStorage.getItem(ADMIN_USER_KEY)
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}

export function setAdminSession(token, admin) {
  localStorage.setItem(ADMIN_TOKEN_KEY, token)
  localStorage.setItem(ADMIN_USER_KEY, JSON.stringify(admin))
}

export function clearAdminSession() {
  localStorage.removeItem(ADMIN_TOKEN_KEY)
  localStorage.removeItem(ADMIN_USER_KEY)
}

export function getRecentTokens() {
  try {
    const raw = localStorage.getItem(RECENT_TOKENS_KEY)
    const list = raw ? JSON.parse(raw) : []
    return Array.isArray(list) ? list : []
  } catch {
    return []
  }
}

export function saveRecentToken(tokenNumber) {
  if (!tokenNumber) return
  const clean = tokenNumber.toUpperCase()
  const next = [clean, ...getRecentTokens().filter((t) => t !== clean)].slice(0, 5)
  localStorage.setItem(RECENT_TOKENS_KEY, JSON.stringify(next))
}

async function request(path, options = {}, { auth = false } = {}) {
  const headers = {
    'Content-Type': 'application/json',
    ...(options.headers || {}),
  }

  if (auth) {
    const token = getAdminToken()
    if (token) {
      headers.Authorization = `Bearer ${token}`
    }
  }

  let res
  try {
    res = await fetch(`${API_BASE}${path}`, {
      ...options,
      headers,
    })
  } catch {
    const err = new Error('Unable to reach QueueLess server. Please check your connection.')
    err.status = 0
    throw err
  }

  let data = {}
  try {
    data = await res.json()
  } catch {
    data = {}
  }

  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`)
    err.status = res.status
    err.data = data
    if (res.status === 401 && auth) {
      clearAdminSession()
    }
    throw err
  }

  return data
}

export const api = {
  health: () => request('/health'),

  getServices: (includeInactive = false) =>
    request(`/services${includeInactive ? '?include_inactive=true' : ''}`),

  createToken: ({ name, phone, service_id }) =>
    request('/tokens', {
      method: 'POST',
      body: JSON.stringify({ name, phone, service_id }),
    }),

  getTokens: ({ service, status, date, search } = {}) => {
    const params = new URLSearchParams()
    if (service && service !== 'ALL') params.set('service', service)
    if (status && status !== 'ALL') params.set('status', status)
    if (date) params.set('date', date)
    if (search) params.set('search', search)
    const qs = params.toString()
    return request(`/tokens${qs ? `?${qs}` : ''}`)
  },

  getTokenByNumber: (tokenNumber) =>
    request(`/tokens/${encodeURIComponent(tokenNumber.trim().toUpperCase())}`),

  getStats: (service) => {
    const qs = service && service !== 'ALL' ? `?service=${encodeURIComponent(service)}` : ''
    return request(`/stats${qs}`)
  },

  // Admin endpoints
  adminLogin: (username, password) =>
    request('/admin/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    }),

  adminMe: () => request('/admin/me', {}, { auth: true }),

  adminLogout: () => request('/admin/logout', { method: 'POST' }),

  adminGetTokens: ({ service, status, search } = {}) => {
    const params = new URLSearchParams()
    if (service && service !== 'ALL') params.set('service', service)
    if (status && status !== 'ALL') params.set('status', status)
    if (search) params.set('search', search)
    const qs = params.toString()
    return request(`/admin/tokens${qs ? `?${qs}` : ''}`, {}, { auth: true })
  },

  adminCallNext: (service_id) =>
    request(
      '/admin/next',
      {
        method: 'POST',
        body: JSON.stringify({ service_id }),
      },
      { auth: true }
    ),

  adminCompleteToken: (tokenId) =>
    request(`/admin/complete/${tokenId}`, { method: 'POST' }, { auth: true }),

  adminSkipToken: (tokenId) =>
    request(`/admin/skip/${tokenId}`, { method: 'POST' }, { auth: true }),

  adminCreateService: (payload) =>
    request(
      '/admin/services',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
      { auth: true }
    ),

  adminUpdateService: (serviceId, payload) =>
    request(
      `/admin/services/${serviceId}`,
      {
        method: 'PUT',
        body: JSON.stringify(payload),
      },
      { auth: true }
    ),
}

export function formatTime(isoString) {
  if (!isoString) return '—'
  try {
    return new Date(isoString).toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
    })
  } catch {
    return isoString
  }
}

export function formatDateTime(isoString) {
  if (!isoString) return '—'
  try {
    return new Date(isoString).toLocaleString([], {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    })
  } catch {
    return isoString
  }
}

export function formatWaitLabel(minutes, status) {
  if (status === 'SERVING') return 'Now serving'
  if (status === 'COMPLETED') return 'Completed'
  if (status === 'SKIPPED') return 'Skipped'
  if (minutes === null || minutes === undefined) return '—'
  if (minutes === 0) return 'Next up (~0 min)'
  return `~${minutes} min`
}

