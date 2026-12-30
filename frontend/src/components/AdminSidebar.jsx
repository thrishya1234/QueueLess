import {
  LayoutDashboard,
  ListOrdered,
  SlidersHorizontal,
  LogOut,
  Layers,
  X,
  ArrowLeft,
} from 'lucide-react'

const SIDEBAR_ITEMS = [
  { id: 'overview', label: 'Queue Overview', icon: LayoutDashboard },
  { id: 'queue', label: 'Live Queue', icon: ListOrdered },
  { id: 'services', label: 'Services & Timing', icon: SlidersHorizontal },
]

export default function AdminSidebar({
  activeTab,
  onSelectTab,
  admin,
  onLogout,
  onBackToSite,
  mobileOpen,
  onCloseMobile,
}) {
  return (
    <>
      {mobileOpen && (
        <div className="sidebar-backdrop" onClick={onCloseMobile} />
      )}
      <aside className={`admin-sidebar ${mobileOpen ? 'open' : ''}`}>
        <div className="sidebar-brand">
          <div className="brand">
            <span className="brand-mark">
              <Layers size={18} strokeWidth={2.4} />
            </span>
            <span className="brand-text">
              Queue<span>Less</span>
            </span>
          </div>
          <button
            type="button"
            className="icon-btn sidebar-close-btn"
            onClick={onCloseMobile}
            aria-label="Close sidebar"
          >
            <X size={18} />
          </button>
        </div>

        <div className="sidebar-section-label">Management</div>
        <nav className="sidebar-nav">
          {SIDEBAR_ITEMS.map((item) => {
            const Icon = item.icon
            const active = activeTab === item.id
            return (
              <button
                key={item.id}
                type="button"
                className={`sidebar-link ${active ? 'active' : ''}`}
                onClick={() => {
                  onSelectTab(item.id)
                  onCloseMobile()
                }}
              >
                <Icon size={18} strokeWidth={2} />
                <span>{item.label}</span>
              </button>
            )
          })}
        </nav>

        <div className="sidebar-divider" />

        <nav className="sidebar-nav">
          <button
            type="button"
            className="sidebar-link"
            onClick={() => {
              onCloseMobile()
              onBackToSite()
            }}
          >
            <ArrowLeft size={18} strokeWidth={2} />
            <span>Customer Portal</span>
          </button>
        </nav>

        <div className="sidebar-footer">
          <div className="admin-profile">
            <div className="admin-avatar">
              {(admin?.full_name || admin?.username || 'A').charAt(0).toUpperCase()}
            </div>
            <div className="admin-meta">
              <div className="admin-name">{admin?.full_name || 'Administrator'}</div>
              <div className="admin-role">@{admin?.username || 'admin'}</div>
            </div>
          </div>
          <button
            type="button"
            className="btn btn-secondary btn-sm btn-block"
            onClick={onLogout}
          >
            <LogOut size={15} />
            Sign Out
          </button>
        </div>
      </aside>
    </>
  )
}

