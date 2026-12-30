import { Clock, CheckCircle2, Radio, SkipForward } from 'lucide-react'

const CONFIG = {
  WAITING: {
    label: 'WAITING',
    className: 'badge badge-waiting',
    icon: Clock,
  },
  SERVING: {
    label: 'SERVING',
    className: 'badge badge-serving',
    icon: Radio,
  },
  COMPLETED: {
    label: 'COMPLETED',
    className: 'badge badge-completed',
    icon: CheckCircle2,
  },
  SKIPPED: {
    label: 'SKIPPED',
    className: 'badge badge-skipped',
    icon: SkipForward,
  },
}

export default function StatusBadge({ status }) {
  const item = CONFIG[status] || {
    label: status || 'UNKNOWN',
    className: 'badge',
    icon: Clock,
  }
  const Icon = item.icon
  return (
    <span className={item.className}>
      <Icon size={13} strokeWidth={2.2} />
      {item.label}
    </span>
  )
}

