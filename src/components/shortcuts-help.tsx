import { useEffect, useRef } from 'react'
import { X } from 'lucide-react'
import { SHORTCUT_GROUPS } from '@/lib/shortcuts'

type ShortcutsHelpProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
}

export function ShortcutsHelp({ open, onOpenChange }: ShortcutsHelpProps) {
  const closeRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!open) return
    const t = window.setTimeout(() => closeRef.current?.focus(), 0)
    return () => window.clearTimeout(t)
  }, [open])

  if (!open) return null

  return (
    <div
      className="modal-overlay pt-[10vh]"
      onClick={() => onOpenChange(false)}
    >
      <div
        className="modal-panel max-w-md"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Keyboard shortcuts"
      >
        <div className="modal-header py-3 pl-4 pr-3">
          <h2 className="font-sans text-[14px] font-semibold text-foreground">
            Keyboard shortcuts
          </h2>
          <button
            ref={closeRef}
            type="button"
            className="ml-auto rounded-md p-1 text-muted-foreground transition-colors hover:bg-accent/40 hover:text-foreground"
            onClick={() => onOpenChange(false)}
            aria-label="Close shortcuts help"
          >
            <X className="size-4" />
          </button>
        </div>

        <div className="max-h-[60vh] overflow-auto px-4 py-3">
          {SHORTCUT_GROUPS.map((group) => (
            <div key={group.title} className="mb-4 last:mb-0">
              <h3 className="mb-2 font-mono text-[11px] tracking-wider text-tape uppercase">
                {group.title}
              </h3>
              <ul className="space-y-1.5">
                {group.shortcuts.map((entry) => (
                  <li
                    key={`${group.title}-${entry.description}`}
                    className="flex items-center justify-between gap-4"
                  >
                    <span className="text-[13px] text-foreground/85">{entry.description}</span>
                    <span className="flex shrink-0 items-center gap-1">
                      {entry.keys.map((k, i) => (
                        <span key={k} className="flex items-center gap-1">
                          {i > 0 ? (
                            <span className="text-[11px] text-muted-foreground/60">or</span>
                          ) : null}
                          <kbd className="pane-kbd text-[11px]">{k}</kbd>
                        </span>
                      ))}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        <div className="modal-footer px-4">
          Press <kbd className="pane-kbd px-1 py-0.5">Esc</kbd> to close
        </div>
      </div>
    </div>
  )
}
