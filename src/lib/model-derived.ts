import type { ModelDerived } from '@/lib/types'

export function formatDerivedLabel(d: ModelDerived): string {
  return d.label ?? d.name.replace(/_/g, ' ')
}

export function formatDerivedValue(d: ModelDerived): string {
  const { value, unit } = d
  if (typeof value === 'boolean') return value ? 'Yes' : 'No'
  if (typeof value === 'string') return value
  if (typeof value !== 'number' || !Number.isFinite(value)) return String(value)

  const u = unit?.toLowerCase() ?? ''
  if (u === 'ratio' || u === 'pct' || u === '%') {
    return `${(value * 100).toFixed(2)}%`
  }
  if (u === 'usd/sh') return `$${value.toFixed(2)}`
  if (u === 'usd') return formatCompactUsd(value)

  const abs = Math.abs(value)
  if (abs >= 1e12) return `${(value / 1e12).toFixed(2)}T`
  if (abs >= 1e9) return `${(value / 1e9).toFixed(2)}B`
  if (abs >= 1e6) return `${(value / 1e6).toFixed(2)}M`
  if (abs >= 1e3) return `${(value / 1e3).toFixed(2)}K`
  return new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(value)
}

function formatCompactUsd(n: number): string {
  const abs = Math.abs(n)
  if (abs >= 1e12) return `$${(n / 1e12).toFixed(2)}T`
  if (abs >= 1e9) return `$${(n / 1e9).toFixed(2)}B`
  if (abs >= 1e6) return `$${(n / 1e6).toFixed(2)}M`
  if (abs >= 1e3) return `$${(n / 1e3).toFixed(2)}K`
  return `$${new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }).format(n)}`
}
