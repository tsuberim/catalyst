import type { LucideIcon } from 'lucide-react'
import { cn } from '@/lib/utils'

type PaneEmptyStateProps = {
  icon?: LucideIcon
  title: string
  hint?: string
  compact?: boolean
  className?: string
}

export function PaneEmptyState({
  icon: Icon,
  title,
  hint,
  compact,
  className,
}: PaneEmptyStateProps) {
  return (
    <div className={cn('pane-empty', compact && 'pane-empty-compact', className)}>
      {Icon ? <Icon className="pane-empty-icon" aria-hidden /> : null}
      <p className="pane-empty-title">{title}</p>
      {hint ? <p className="pane-empty-hint">{hint}</p> : null}
    </div>
  )
}
