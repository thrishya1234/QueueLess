export default function LoadingSpinner({ label = 'Loading...', size = 'md' }) {
  return (
    <div className={`loading-wrap loading-${size}`}>
      <span className="spinner" aria-hidden="true" />
      {label && <span className="loading-label">{label}</span>}
    </div>
  )
}

