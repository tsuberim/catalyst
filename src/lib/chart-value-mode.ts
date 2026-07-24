import { useCallback, useSyncExternalStore } from 'react'
import type { ChartValueMode } from '@/lib/xbrl-chart-data'

const STORAGE_KEY = 'catalyst-chart-value-mode'
const DEFAULT: ChartValueMode = 'absolute'

const listeners = new Set<() => void>()

function readStoredMode(): ChartValueMode {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw === 'absolute' || raw === 'percent') return raw
  } catch {
    /* localStorage unavailable */
  }
  return DEFAULT
}

let valueMode: ChartValueMode = readStoredMode()

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

function getSnapshot(): ChartValueMode {
  return valueMode
}

function emit() {
  for (const listener of listeners) listener()
}

function setChartValueMode(mode: ChartValueMode) {
  if (mode === valueMode) return
  valueMode = mode
  try {
    localStorage.setItem(STORAGE_KEY, mode)
  } catch {
    /* localStorage unavailable */
  }
  emit()
}

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event) => {
    if (event.key !== STORAGE_KEY) return
    valueMode = readStoredMode()
    emit()
  })
}

export function useChartValueMode(): [ChartValueMode, (mode: ChartValueMode) => void] {
  const current = useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
  const setMode = useCallback((mode: ChartValueMode) => setChartValueMode(mode), [])
  return [current, setMode]
}
