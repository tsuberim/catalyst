import { formatDerivedLabel, formatDerivedValue } from '@/lib/model-derived'
import type { ModelDerived } from '@/lib/types'
import { cn } from '@/lib/utils'

type ModelDerivedVarsProps = {
  derived: ModelDerived[]
  className?: string
}

export function ModelDerivedVars({ derived, className }: ModelDerivedVarsProps) {
  if (!derived.length) return null

  return (
    <div className={cn('model-derived-bar', className)}>
      <span className="model-derived-eyebrow">Derived</span>
      <div className="model-derived-grid">
        {derived.map((d) => (
          <div key={d.name} className="model-derived-chip">
            <span className="model-derived-label">{formatDerivedLabel(d)}</span>
            <span className="model-derived-value">{formatDerivedValue(d)}</span>
            {d.unit && !['ratio', 'pct', '%', 'usd', 'usd/sh'].includes(d.unit.toLowerCase()) ? (
              <span className="model-derived-unit">{d.unit}</span>
            ) : null}
          </div>
        ))}
      </div>
    </div>
  )
}
