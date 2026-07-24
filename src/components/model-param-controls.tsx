import {
  Fragment,
  useCallback,
  useEffect,
  useMemo,
  useState,
  type CSSProperties,
} from 'react'
import { ChevronDown } from 'lucide-react'
import type { ModelParamDef, ModelParamType, ModelParamValues } from '@/lib/types'
import { coerceParamValue, paramSliderRange } from '@/lib/model-params'
import { cn } from '@/lib/utils'

type ParamChangeOptions = {
  fast?: boolean
  immediate?: boolean
}

type ModelParamControlsProps = {
  defs: ModelParamDef[]
  values: ModelParamValues
  onChange: (
    name: string,
    value: number | boolean | string,
    options?: ParamChangeOptions,
  ) => void
  onCommit?: () => void
  expanded: boolean
  onExpandedChange: (expanded: boolean) => void
  className?: string
}

type ParamGroup = {
  id: string
  label: string
  names: string[]
}

const PARAM_GROUPS: ParamGroup[] = [
  {
    id: 'forecast',
    label: 'Forecast',
    names: ['growth_rate', 'forecast_quarters', 'scenario'],
  },
  {
    id: 'discount',
    label: 'Discount',
    names: ['use_erp', 'beta', 'fixed_discount_rate'],
  },
]

const SELECTED_PARAM_KEY = 'catalyst-model-param-selected'

function formatParamLabel(name: string): string {
  return name.replace(/_/g, ' ')
}

function groupParamDefs(defs: ModelParamDef[]): { group: ParamGroup | null; defs: ModelParamDef[] }[] {
  const used = new Set<string>()
  const sections: { group: ParamGroup | null; defs: ModelParamDef[] }[] = []

  for (const group of PARAM_GROUPS) {
    const matched = defs.filter((d) => group.names.includes(d.name))
    if (!matched.length) continue
    matched.forEach((d) => used.add(d.name))
    sections.push({ group, defs: matched })
  }

  const rest = defs.filter((d) => !used.has(d.name))
  if (rest.length) sections.push({ group: null, defs: rest })

  return sections
}

function loadSelectedParam(defs: ModelParamDef[]): string | null {
  if (!defs.length) return null
  try {
    const saved = localStorage.getItem(SELECTED_PARAM_KEY)
    if (saved && defs.some((d) => d.name === saved)) return saved
  } catch {
    /* localStorage unavailable */
  }
  return defs[0]?.name ?? null
}

function saveSelectedParam(name: string) {
  try {
    localStorage.setItem(SELECTED_PARAM_KEY, name)
  } catch {
    /* localStorage unavailable */
  }
}

function resolveSelectedParam(current: string | null, defs: ModelParamDef[]): string | null {
  if (!defs.length) return null
  if (current && defs.some((d) => d.name === current)) return current
  return loadSelectedParam(defs)
}

export function ModelParamControls({
  defs,
  values,
  onChange,
  onCommit,
  expanded,
  onExpandedChange,
  className,
}: ModelParamControlsProps) {
  const sections = useMemo(() => groupParamDefs(defs), [defs])
  const flatDefs = useMemo(() => sections.flatMap((s) => s.defs), [sections])
  const [selectedName, setSelectedName] = useState<string | null>(() => loadSelectedParam(defs))

  useEffect(() => {
    setSelectedName((prev) => resolveSelectedParam(prev, defs))
  }, [defs])

  const selectedDef = useMemo(
    () => flatDefs.find((d) => d.name === selectedName) ?? flatDefs[0] ?? null,
    [flatDefs, selectedName],
  )

  const selectParam = useCallback((name: string) => {
    setSelectedName(name)
    saveSelectedParam(name)
  }, [])

  if (!defs.length) return null

  return (
    <div
      className={cn(
        'model-param-bar shrink-0 border-b border-border/40 bg-[var(--panel-c)]',
        className,
      )}
    >
      <button
        type="button"
        className="model-param-toggle"
        onClick={() => onExpandedChange(!expanded)}
        aria-expanded={expanded}
      >
        <span className="font-mono text-[9px] tracking-wide text-muted-foreground/70 uppercase">
          Parameters
        </span>
        <span className="font-mono text-[9px] tabular-nums text-muted-foreground/50">
          {defs.length}
        </span>
        <ChevronDown
          className={cn(
            'ml-auto size-3 text-muted-foreground/60 transition-transform',
            expanded && 'rotate-180',
          )}
        />
      </button>

      {expanded ? (
        <div className="model-param-body">
          <div className="model-param-row">
            <select
              className="model-param-select"
              value={selectedDef?.name ?? ''}
              aria-label="Model parameter"
              onChange={(e) => selectParam(e.target.value)}
            >
              {sections.map(({ group, defs: sectionDefs }) =>
                group ? (
                  <optgroup key={group.id} label={group.label}>
                    {sectionDefs.map((def) => (
                      <option key={def.name} value={def.name}>
                        {formatParamLabel(def.name)}
                      </option>
                    ))}
                  </optgroup>
                ) : (
                  <Fragment key="other">
                    {sectionDefs.map((def) => (
                      <option key={def.name} value={def.name}>
                        {formatParamLabel(def.name)}
                      </option>
                    ))}
                  </Fragment>
                ),
              )}
            </select>

            {selectedDef ? (
              <div className="model-param-control">
                <ParamControl
                  def={selectedDef}
                  value={coerceParamValue(
                    values[selectedDef.name] ?? selectedDef.default,
                    selectedDef.type,
                    selectedDef.options,
                  )}
                  onChange={(next, options) => onChange(selectedDef.name, next, options)}
                  onCommit={onCommit}
                />
              </div>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  )
}

function ParamControl({
  def,
  value,
  onChange,
  onCommit,
}: {
  def: ModelParamDef
  value: number | boolean | string
  onChange: (value: number | boolean | string, options?: ParamChangeOptions) => void
  onCommit?: () => void
}) {
  const label = formatParamLabel(def.name)

  if (def.type === 'bool') {
    const checked = Boolean(value)
    return (
      <label className="model-param-field model-param-field--inline model-param-field--row">
        <button
          type="button"
          role="checkbox"
          aria-checked={checked}
          aria-label={label}
          className={cn('model-param-check', checked && 'model-param-check--on')}
          onClick={() => onChange(!checked, { immediate: true })}
        >
          {checked ? (
            <svg viewBox="0 0 12 12" className="size-2.5" aria-hidden>
              <path
                d="M2 6l3 3 5-5"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          ) : null}
        </button>
        <span className="model-param-value">{checked ? 'on' : 'off'}</span>
      </label>
    )
  }

  if (def.type === 'enum' || (def.options?.length ?? 0) > 0) {
    const options =
      def.options?.length ? def.options : [String(def.default ?? '')].filter(Boolean)
    const current = String(coerceParamValue(value, 'enum', options))
    return (
      <div className="model-param-field model-param-field--enum model-param-field--row">
        <div className="model-param-segment" role="radiogroup" aria-label={label}>
          {options.map((opt) => (
            <button
              key={opt}
              type="button"
              role="radio"
              aria-checked={current === opt}
              className={cn(
                'model-param-segment-btn',
                current === opt && 'model-param-segment-btn--active',
              )}
              onClick={() => onChange(opt, { immediate: true })}
            >
              {opt}
            </button>
          ))}
        </div>
      </div>
    )
  }

  const defaultNum = Number(def.default)
  const parsed = Number(value)
  const num = Number.isFinite(parsed) ? parsed : Number.isFinite(defaultNum) ? defaultNum : 0
  const { min, max, step } = paramSliderRange(
    Number.isFinite(defaultNum) ? defaultNum : num,
    def.type,
  )
  const progress = max > min ? ((num - min) / (max - min)) * 100 : 0

  return (
    <div className="model-param-field model-param-field--slider model-param-field--row">
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={num}
        aria-label={label}
        onChange={(e) => onChange(parseParamNumber(e.target.value, def.type))}
        onMouseUp={onCommit}
        onTouchEnd={onCommit}
        className="model-now-slider"
        style={{ '--slider-progress': `${progress}%` } as CSSProperties}
      />
      <span className="model-param-value">{formatParamNumber(num, def.type)}</span>
    </div>
  )
}

function formatParamNumber(value: number, type: ModelParamType): string {
  if (!Number.isFinite(value)) return '—'
  if (type === 'int') return String(Math.trunc(value))
  if (Math.abs(value) >= 1) return value.toFixed(2)
  return value.toFixed(4)
}

function parseParamNumber(raw: string, type: ModelParamType): number {
  const num = Number(raw)
  if (type === 'int') return Math.trunc(num)
  return num
}
