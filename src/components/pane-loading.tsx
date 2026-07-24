import { Loader2 } from 'lucide-react'
import { cn } from '@/lib/utils'

type PaneLoadingProps = {
  label?: string
  compact?: boolean
  light?: boolean
  className?: string
}

export function PaneLoading({ label, compact, light, className }: PaneLoadingProps) {
  return (
    <div
      className={cn(
        'pane-loading',
        compact && 'pane-loading-compact',
        light && 'pane-loading-light',
        className,
      )}
      role="status"
      aria-live="polite"
      aria-busy="true"
    >
      <Loader2 className="pane-loading-spinner" aria-hidden />
      {label ? <span className="pane-loading-label">{label}</span> : null}
    </div>
  )
}
