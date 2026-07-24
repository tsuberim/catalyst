import type { ReactNode } from 'react'

export function PaneHeader({
  title,
  meta,
  actions,
}: {
  title: string
  meta?: string
  actions?: ReactNode
}) {
  return (
    <div className="pane-strip flex items-center gap-1.5">
      <span className="text-[11px] font-medium tracking-wider text-muted-foreground uppercase">
        {title}
      </span>
      {meta ? (
        <span className="truncate font-mono text-[11px] text-muted-foreground/80">
          {meta}
        </span>
      ) : null}
      {actions ? <div className="ml-auto shrink-0">{actions}</div> : null}
    </div>
  )
}
