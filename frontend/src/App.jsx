import { useState, useCallback, useEffect } from 'react'
import Navbar from './components/Navbar.jsx'
import ToastContainer from './components/Toast.jsx'
import CustomerPage from './pages/CustomerPage.jsx'
import TrackTokenPage from './pages/TrackTokenPage.jsx'
import DisplayBoardPage from './pages/DisplayBoardPage.jsx'
import AdminLoginPage from './pages/AdminLoginPage.jsx'
import AdminDashboardPage from './pages/AdminDashboardPage.jsx'
import { api, getAdminToken, getStoredAdmin, clearAdminSession } from './services/api.js'

const PAGE_FROM_HASH = {
  '': 'home',
  '#home': 'home',
  '#track': 'track',
  '#display': 'display',
  '#admin': 'admin',
}

function getInitialPage() {
  return PAGE_FROM_HASH[window.location.hash.toLowerCase()] || 'home'
}

export default function App() {
  const [activePage, setActivePage] = useState(getInitialPage)
  const [admin, setAdmin] = useState(() => (getAdminToken() ? getStoredAdmin() : null))
  const [toasts, setToasts] = useState([])

  const addToast = useCallback(({ type = 'info', title, message }) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
    setToasts((prev) => [...prev.slice(-3), { id, type, title, message }])
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id))
    }, 4500)
  }, [])

  const dismissToast = useCallback((id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id))
  }, [])

  const navigate = useCallback((page) => {
    setActivePage(page)
    window.location.hash = page === 'home' ? '' : `#${page}`
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }, [])

  // Listen to browser hash navigation
  useEffect(() => {
    const onHashChange = () => setActivePage(getInitialPage())
    window.addEventListener('hashchange', onHashChange)
    return () => window.removeEventListener('hashchange', onHashChange)
  }, [])

  // Validate stored admin session on boot
  useEffect(() => {
    if (!getAdminToken()) return
    api
      .adminMe()
      .then((res) => setAdmin(res.admin))
      .catch(() => {
        clearAdminSession()
        setAdmin(null)
      })
  }, [])

  const isAdminDashboard = activePage === 'admin' && Boolean(admin)

  return (
    <div className="app-shell">
      {!isAdminDashboard && (
        <Navbar
          activePage={activePage}
          onNavigate={navigate}
          isAdminAuth={Boolean(admin)}
        />
      )}

      {activePage === 'home' && (
        <main className="main-area">
          <CustomerPage onToast={addToast} onNavigate={navigate} />
        </main>
      )}

      {activePage === 'track' && (
        <main className="main-area">
          <TrackTokenPage onToast={addToast} onNavigate={navigate} />
        </main>
      )}

      {activePage === 'display' && (
        <main className="main-area">
          <DisplayBoardPage />
        </main>
      )}

      {activePage === 'admin' && !admin && (
        <main className="main-area">
          <AdminLoginPage
            onLoginSuccess={(loggedAdmin) => setAdmin(loggedAdmin)}
            onToast={addToast}
          />
        </main>
      )}

      {isAdminDashboard && (
        <AdminDashboardPage
          admin={admin}
          onLogout={() => setAdmin(null)}
          onBackToSite={() => navigate('home')}
          onToast={addToast}
        />
      )}

      {!isAdminDashboard && (
        <footer className="footer">
          <div className="footer-inner">
            <span>
              <strong>QueueLess</strong> — Smart Token &amp; Waiting Time System
            </span>
            <span className="footer-muted">
              Real-time digital queue management powered by Flask, SQLite &amp; React
            </span>
          </div>
        </footer>
      )}

      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </div>
  )
}

