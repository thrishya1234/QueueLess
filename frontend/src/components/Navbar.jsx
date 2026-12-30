import { useState } from 'react'
import {
  Ticket,
  Search,
  Monitor,
  ShieldCheck,
  Menu,
  X,
  Layers,
} from 'lucide-react'

const NAV_ITEMS = [
  { id: 'home', label: 'Get Token', icon: Ticket },
  { id: 'track', label: 'Track Token', icon: Search },
  { id: 'display', label: 'Live Board', icon: Monitor },
  { id: 'admin', label: 'Admin Portal', icon: ShieldCheck },
]

export default function Navbar({ activePage, onNavigate, isAdminAuth }) {
  const [menuOpen, setMenuOpen] = useState(false)

  const handleNav = (id) => {
    setMenuOpen(false)
    onNavigate(id)
  }

  return (
    <header className="navbar">
      <div className="navbar-inner">
        <button
          type="button"
          className="brand"
          onClick={() => handleNav('home')}
        >
          <span className="brand-mark">
            <Layers size={20} strokeWidth={2.4} />
          </span>
          <span className="brand-text">
            Queue<span>Less</span>
          </span>
        </button>

        <nav className={`nav-links ${menuOpen ? 'nav-links-open' : ''}`}>
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon
            const active = activePage === item.id
            return (
              <button
                key={item.id}
                type="button"
                className={`nav-link ${active ? 'nav-link-active' : ''} ${
                  item.id === 'admin' ? 'nav-link-admin' : ''
                }`}
                onClick={() => handleNav(item.id)}
              >
                <Icon size={16} strokeWidth={2} />
                <span>{item.label}</span>
                {item.id === 'admin' && isAdminAuth && (
                  <span className="nav-dot" title="Admin signed in" />
                )}
              </button>
            )
          })}
        </nav>

        <button
          type="button"
          className="mobile-menu-btn"
          onClick={() => setMenuOpen((o) => !o)}
          aria-label="Toggle navigation menu"
        >
          {menuOpen ? <X size={20} /> : <Menu size={20} />}
        </button>
      </div>
    </header>
  )
}

