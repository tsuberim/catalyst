import {
  forwardRef,
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
} from 'react'
import type { Monaco } from '@monaco-editor/react'
import type { editor } from 'monaco-editor'
import {
  ChevronLeft,
  ChevronRight,
  Copy,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
  Trash2,
  Zap,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ModelDerivedVars } from '@/components/model-derived-vars'
import { ModelParamControls } from '@/components/model-param-controls'
import {
  ModelPredictionsChart,
  predictionTabBadge,
} from '@/components/model-predictions-chart'
import { PaneLoading } from '@/components/pane-loading'
import {
  clearDcfModel,
  DCF_TEMPLATE,
  loadDcfModel,
  saveDcfModel,
} from '@/lib/dcf-template'
import { defineCatalystMonacoTheme } from '@/lib/monaco-theme'
import {
  getPyodideLoadState,
  runPythonCode,
  subscribePyodideLoadState,
  type PyodideLoadState,
} from '@/lib/pyodide-runner'
import {
  clearParamValues,
  extractParamsFromCode,
  loadParamValues,
  mergeParamValues,
  saveParamValues,
} from '@/lib/model-params'
import type {
  ModelActual,
  ModelDerived,
  ModelParamDef,
  ModelParamValues,
  ModelPrediction,
} from '@/lib/types'
import { isEditableTarget, isMonacoFocused } from '@/lib/shortcuts'
import { cn } from '@/lib/utils'

const MonacoEditor = lazy(() => import('@monaco-editor/react'))

const MIN_EDITOR_H = 80
const MIN_OUTPUT_H = 80
const MIN_EDITOR_W = 280
const MIN_OUTPUT_W = 280
const SPLIT_HANDLE = 4
const DEFAULT_EDITOR_RATIO = 0.62
const SPLIT_STORAGE_KEY = 'catalyst-model-split'
const NOW_STORAGE_KEY = 'catalyst-model-now'
const NOW_RANGE_YEARS = 5
const AUTO_RUN_DEBOUNCE_MS = 500
const PARAM_AUTO_RUN_DEBOUNCE_MS = 250
const AUTO_RUN_NOW_DEBOUNCE_MS = 150
const PLAY_STEP_MS = 200
const FULLSCREEN_WIDE_MQ = '(min-width: 768px)'

type Quarter = 1 | 2 | 3 | 4

function useMatchMedia(query: string): boolean {
  const [matches, setMatches] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia(query).matches : false,
  )
  useEffect(() => {
    const mq = window.matchMedia(query)
    const onChange = () => setMatches(mq.matches)
    onChange()
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [query])
  return matches
}

function clamp(n: number, min: number, max: number) {
  return Math.max(min, Math.min(max, n))
}

function quarterOfDate(d: Date): Quarter {
  return (Math.floor(d.getMonth() / 3) + 1) as Quarter
}

/** Last calendar day of the quarter at local noon. */
function quarterEndDate(year: number, quarter: Quarter): Date {
  const month = quarter * 3
  const day = new Date(year, month, 0).getDate()
  return new Date(year, month - 1, day, 12, 0, 0, 0)
}

function snapToQuarterEnd(d: Date): Date {
  return quarterEndDate(d.getFullYear(), quarterOfDate(d))
}

function addQuarters(d: Date, count: number): Date {
  const startQuarter = quarterOfDate(d)
  const startYear = d.getFullYear()
  const total = startYear * 4 + (startQuarter - 1) + count
  const year = Math.floor(total / 4)
  const quarter = ((total % 4) + 4) % 4
  return quarterEndDate(year, (quarter + 1) as Quarter)
}

function quartersBetween(min: Date, max: Date): number {
  const start = min.getFullYear() * 4 + (quarterOfDate(min) - 1)
  const end = max.getFullYear() * 4 + (quarterOfDate(max) - 1)
  return Math.max(0, end - start)
}

function currentQuarterEnd(from = new Date()): Date {
  return snapToQuarterEnd(from)
}

function modelNowRange(): { min: Date; max: Date; quarterCount: number } {
  const max = currentQuarterEnd()
  const min = addQuarters(max, -NOW_RANGE_YEARS * 4)
  const quarterCount = quartersBetween(min, max)
  return { min, max, quarterCount }
}

function clampModelNow(d: Date, min: Date, max: Date): Date {
  return snapToQuarterEnd(
    new Date(clamp(d.getTime(), min.getTime(), max.getTime())),
  )
}

function formatQuarterLabel(d: Date): string {
  return `Q${quarterOfDate(d)} ${d.getFullYear()}`
}

function formatModelNow(d: Date): string {
  return `${formatQuarterLabel(d)} (${d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })})`
}

function toDatetimeLocalValue(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function loadModelNow(): Date {
  const { min, max } = modelNowRange()
  try {
    const raw = localStorage.getItem(NOW_STORAGE_KEY)
    if (!raw) return max
    const parsed = JSON.parse(raw) as { iso?: string }
    if (typeof parsed.iso !== 'string') return max
    const saved = new Date(parsed.iso)
    if (Number.isNaN(saved.getTime())) return max
    return clampModelNow(saved, min, max)
  } catch {
    return max
  }
}

function saveModelNow(d: Date) {
  try {
    localStorage.setItem(NOW_STORAGE_KEY, JSON.stringify({ iso: d.toISOString() }))
  } catch {
    /* ignore quota errors */
  }
}

function loadEditorRatio(): number {
  try {
    const raw = localStorage.getItem(SPLIT_STORAGE_KEY)
    if (!raw) return DEFAULT_EDITOR_RATIO
    const parsed = JSON.parse(raw) as { editorRatio?: number }
    const ratio = parsed.editorRatio
    if (typeof ratio === 'number' && ratio > 0 && ratio < 1) return ratio
  } catch {
    /* ignore */
  }
  return DEFAULT_EDITOR_RATIO
}

function saveEditorRatio(ratio: number) {
  try {
    localStorage.setItem(SPLIT_STORAGE_KEY, JSON.stringify({ editorRatio: ratio }))
  } catch {
    /* ignore quota errors */
  }
}

function mergeRuntimeParamDefs(
  scanned: ModelParamDef[],
  runtime: ModelParamDef[],
): ModelParamDef[] {
  const scannedByName = new Map(scanned.map((d) => [d.name, d]))
  const merged: ModelParamDef[] = []
  const seen = new Set<string>()

  for (const runDef of runtime) {
    seen.add(runDef.name)
    const scanDef = scannedByName.get(runDef.name)
    if (scanDef?.type === 'enum' || runDef.type === 'enum') {
      const options = runDef.options?.length
        ? runDef.options
        : (scanDef?.options ?? [])
      const defaultVal = runDef.default ?? scanDef?.default ?? options[0] ?? ''
      merged.push({
        name: runDef.name,
        type: 'enum',
        default: options.includes(String(defaultVal))
          ? defaultVal
          : (options[0] ?? defaultVal),
        options,
      })
    } else {
      merged.push(runDef)
    }
  }

  for (const scanDef of scanned) {
    if (!seen.has(scanDef.name)) merged.push(scanDef)
  }

  return merged
}

export type ModelEditorPaneHandle = {
  focusPanel: () => void
}

type ModelEditorPaneProps = {
  ticker?: string | null
  fullscreen?: boolean
  onFullscreenChange?: (fullscreen: boolean) => void
}

type RunStatus = 'idle' | 'loading-runtime' | 'loading-data' | 'running' | 'done' | 'error'

type OutputTab = 'logs' | 'predictions'

export const ModelEditorPane = forwardRef<ModelEditorPaneHandle, ModelEditorPaneProps>(
  function ModelEditorPane({ ticker, fullscreen = false, onFullscreenChange }, ref) {
    const editorRef = useRef<editor.IStandaloneCodeEditor | null>(null)
    const saveTimerRef = useRef<number | null>(null)
    const runRef = useRef<(() => void) | null>(null)
    const scheduleAutoRunRef = useRef<
      ((options?: { immediate?: boolean; fast?: boolean }) => void) | null
    >(null)
    const logEndRef = useRef<HTMLDivElement>(null)
    const splitContainerRef = useRef<HTMLDivElement>(null)
    const editorRatioRef = useRef(loadEditorRatio())
    const modelNowRef = useRef<Date>(loadModelNow())
    const allowAutoRunRef = useRef(false)
    const autoRunTimerRef = useRef<number | null>(null)
    const runningRef = useRef(false)
    const pendingRunRef = useRef(false)
    const runGenerationRef = useRef(0)
    const initialRunKeyRef = useRef<string | null>(null)
    const isPlayingRef = useRef(false)
    const playTimerRef = useRef<number | null>(null)
    const [editorRatio, setEditorRatio] = useState(() => editorRatioRef.current)
    const [code, setCode] = useState(() => loadDcfModel(ticker))
    const [copied, setCopied] = useState(false)
    const [logsCopied, setLogsCopied] = useState(false)
    const [runStatus, setRunStatus] = useState<RunStatus>('idle')
    const [stdout, setStdout] = useState('')
    const [stderr, setStderr] = useState('')
    const [predictions, setPredictions] = useState<ModelPrediction[]>([])
    const [derived, setDerived] = useState<ModelDerived[]>([])
    const [actuals, setActuals] = useState<ModelActual[]>([])
    const [paramDefs, setParamDefs] = useState<ModelParamDef[]>([])
    const [paramValues, setParamValues] = useState<ModelParamValues>(() =>
      mergeParamValues(extractParamsFromCode(loadDcfModel(ticker)), loadParamValues(ticker)),
    )
    const paramValuesRef = useRef<ModelParamValues>(paramValues)
    const [outputTab, setOutputTab] = useState<OutputTab>('logs')
    const outputTabTouchedRef = useRef(false)
    const didAutoSwitchOutputTabRef = useRef(false)
    const [selectedPredictionConcept, setSelectedPredictionConcept] = useState('')
    const [modelNow, setModelNow] = useState(() => loadModelNow())
    const [isPlaying, setIsPlaying] = useState(false)
    const [paramsExpanded, setParamsExpanded] = useState(true)
    const isFullscreen = fullscreen
    const prevFullscreenRef = useRef(false)
    const isWideViewport = useMatchMedia(FULLSCREEN_WIDE_MQ)
    const horizontalSplit = isFullscreen && isWideViewport
    const [runtimeState, setRuntimeState] = useState<PyodideLoadState>(() =>
      getPyodideLoadState(),
    )

    const { min: nowMin, max: nowMax } = useMemo(() => modelNowRange(), [])
    const canStepNowPrev = modelNow.getTime() > nowMin.getTime()
    const canStepNowNext = modelNow.getTime() < nowMax.getTime()

    useEffect(() => {
      setCode(loadDcfModel(ticker))
      const defs = extractParamsFromCode(loadDcfModel(ticker))
      const merged = mergeParamValues(defs, loadParamValues(ticker))
      setParamDefs(defs)
      setParamValues(merged)
      paramValuesRef.current = merged

      setSelectedPredictionConcept('')

      const runKey = ticker ?? ''
      if (initialRunKeyRef.current !== runKey) {
        initialRunKeyRef.current = runKey
        outputTabTouchedRef.current = false
        didAutoSwitchOutputTabRef.current = false
        if (allowAutoRunRef.current) {
          scheduleAutoRunRef.current?.({ immediate: true })
        }
      }
    }, [ticker])

    const scannedParamDefs = useMemo(() => extractParamsFromCode(code), [code])

    useEffect(() => {
      setParamDefs(scannedParamDefs)
      setParamValues((prev) => {
        const merged = mergeParamValues(scannedParamDefs, {
          ...loadParamValues(ticker),
          ...prev,
        })
        paramValuesRef.current = merged
        return merged
      })
    }, [scannedParamDefs, ticker])

    useEffect(() => subscribePyodideLoadState(setRuntimeState), [])

    useEffect(() => {
      modelNowRef.current = modelNow
    }, [modelNow])

    useEffect(() => {
      paramValuesRef.current = paramValues
    }, [paramValues])

    useEffect(() => {
      isPlayingRef.current = isPlaying
    }, [isPlaying])

    useEffect(() => {
      const id = window.setTimeout(() => {
        allowAutoRunRef.current = true
        scheduleAutoRunRef.current?.({ immediate: true })
      }, 0)
      return () => window.clearTimeout(id)
    }, [])

    useImperativeHandle(ref, () => ({
      focusPanel: () => {
        editorRef.current?.focus()
      },
    }))

    useEffect(() => {
      editorRatioRef.current = editorRatio
    }, [editorRatio])

    const startSplitDrag = useCallback((e: MouseEvent) => {
      e.preventDefault()
      const container = splitContainerRef.current
      if (!container) return

      const horizontal = isFullscreen && window.matchMedia(FULLSCREEN_WIDE_MQ).matches
      const available = horizontal
        ? container.clientWidth - SPLIT_HANDLE
        : container.clientHeight - SPLIT_HANDLE
      const minPrimary = horizontal ? MIN_EDITOR_W : MIN_EDITOR_H
      const minSecondary = horizontal ? MIN_OUTPUT_W : MIN_OUTPUT_H
      if (available <= minPrimary + minSecondary) return

      const startPos = horizontal ? e.clientX : e.clientY
      const startRatio = editorRatioRef.current

      document.body.classList.add(horizontal ? 'is-resizing' : 'is-resizing-vertical')
      document.body.style.cursor = horizontal ? 'col-resize' : 'row-resize'
      document.body.style.userSelect = 'none'

      const onMove = (ev: globalThis.MouseEvent) => {
        const delta = (horizontal ? ev.clientX : ev.clientY) - startPos
        const startPrimary = startRatio * available
        const nextPrimary = clamp(startPrimary + delta, minPrimary, available - minSecondary)
        setEditorRatio(nextPrimary / available)
      }

      const onUp = () => {
        document.body.classList.remove('is-resizing', 'is-resizing-vertical')
        document.body.style.cursor = ''
        document.body.style.userSelect = ''
        document.removeEventListener('mousemove', onMove)
        document.removeEventListener('mouseup', onUp)
        saveEditorRatio(editorRatioRef.current)
      }

      document.addEventListener('mousemove', onMove)
      document.addEventListener('mouseup', onUp)
    }, [isFullscreen])

    useEffect(() => {
      logEndRef.current?.scrollIntoView({ block: 'end' })
    }, [stdout, stderr, runStatus])

    const persist = useCallback(
      (value: string) => {
        if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current)
        saveTimerRef.current = window.setTimeout(() => {
          saveDcfModel(value, ticker)
        }, 400)
      },
      [ticker],
    )

    const handleChange = useCallback(
      (value: string | undefined) => {
        const next = value ?? ''
        setCode(next)
        persist(next)
        scheduleAutoRunRef.current?.()
      },
      [persist],
    )

    const handleCopyLogs = useCallback(async () => {
      const text = [stdout, stderr].filter(Boolean).join('\n')
      if (!text) return
      try {
        await navigator.clipboard.writeText(text)
        setLogsCopied(true)
        window.setTimeout(() => setLogsCopied(false), 1500)
      } catch {
        /* clipboard denied */
      }
    }, [stdout, stderr])

    const handleCopy = useCallback(async () => {
      try {
        await navigator.clipboard.writeText(code)
        setCopied(true)
        window.setTimeout(() => setCopied(false), 1500)
      } catch {
        /* clipboard denied */
      }
    }, [code])

    const handleReset = useCallback(() => {
      clearDcfModel(ticker)
      clearParamValues(ticker)
      setCode(DCF_TEMPLATE)
      saveDcfModel(DCF_TEMPLATE, ticker)
      const defs = extractParamsFromCode(DCF_TEMPLATE)
      const defaults = mergeParamValues(defs, {})
      setParamDefs(defs)
      setParamValues(defaults)
      paramValuesRef.current = defaults
      scheduleAutoRunRef.current?.({ immediate: true })
    }, [ticker])

    const handleClearLogs = useCallback(() => {
      setStdout('')
      setStderr('')
      setPredictions([])
      setDerived([])
      setSelectedPredictionConcept('')
      setRunStatus('idle')
    }, [])

    const handleOutputTabChange = useCallback((tab: OutputTab) => {
      outputTabTouchedRef.current = true
      setOutputTab(tab)
    }, [])

    const updateModelNow = useCallback(
      (next: Date) => {
        const snapped = clampModelNow(next, nowMin, nowMax)
        modelNowRef.current = snapped
        setModelNow(snapped)
        saveModelNow(snapped)
      },
      [nowMin, nowMax],
    )

    const clearAutoRunTimer = useCallback(() => {
      if (autoRunTimerRef.current !== null) {
        window.clearTimeout(autoRunTimerRef.current)
        autoRunTimerRef.current = null
      }
    }, [])

    const executeRun = useCallback(
      async (now: Date) => {
        if (runtimeState === 'error') return

        const source = (editorRef.current?.getValue() ?? code).trim()
        if (!source) return

        if (runningRef.current) {
          pendingRunRef.current = true
          return
        }

        const generation = ++runGenerationRef.current
        runningRef.current = true
        setRunStatus(getPyodideLoadState() === 'ready' ? 'running' : 'loading-runtime')

        try {
          const result = await runPythonCode(source, {
            onLoadingRuntime: () => {
              if (generation === runGenerationRef.current) setRunStatus('loading-runtime')
            },
            onLoadingData: () => {
              if (generation === runGenerationRef.current) setRunStatus('loading-data')
            },
            onRunning: () => {
              if (generation === runGenerationRef.current) setRunStatus('running')
            },
            now,
            ticker,
            paramValues: paramValuesRef.current,
          })

          if (generation !== runGenerationRef.current) return

          if (!pendingRunRef.current) {
            setStdout(result.stdout)
            setStderr(result.stderr)
            setPredictions(result.predictions)
            setDerived(result.derived)
            setActuals(result.actuals)
            if (result.params.length) {
              setParamDefs((prev) => mergeRuntimeParamDefs(prev, result.params))
            }
            if (
              (result.predictions.length || result.derived.length) &&
              !outputTabTouchedRef.current &&
              !didAutoSwitchOutputTabRef.current
            ) {
              didAutoSwitchOutputTabRef.current = true
              setOutputTab('predictions')
            }
            setRunStatus(result.stderr || result.timedOut ? 'error' : 'done')
          }
        } catch (err) {
          if (generation !== runGenerationRef.current) return
          if (pendingRunRef.current) return
          const message = err instanceof Error ? err.message : String(err)
          setStderr(message)
          setRunStatus('error')
        } finally {
          runningRef.current = false

          if (pendingRunRef.current) {
            pendingRunRef.current = false
            void executeRun(modelNowRef.current)
          }
        }
      },
      [code, runtimeState, ticker],
    )

    const scheduleAutoRun = useCallback(
      (options?: { immediate?: boolean; fast?: boolean; debounceMs?: number }) => {
        if (!allowAutoRunRef.current || isPlayingRef.current) return
        if (runtimeState === 'error') return

        const source = (editorRef.current?.getValue() ?? code).trim()
        if (!source) return

        clearAutoRunTimer()

        const delay = options?.immediate
          ? 0
          : (options?.debounceMs ??
              (options?.fast ? AUTO_RUN_NOW_DEBOUNCE_MS : AUTO_RUN_DEBOUNCE_MS))
        autoRunTimerRef.current = window.setTimeout(() => {
          autoRunTimerRef.current = null
          void executeRun(modelNowRef.current)
        }, delay)
      },
      [clearAutoRunTimer, code, executeRun, runtimeState],
    )

    const flushAutoRun = useCallback(() => {
      if (!allowAutoRunRef.current || isPlayingRef.current) return
      if (runtimeState === 'error') return

      const source = (editorRef.current?.getValue() ?? code).trim()
      if (!source) return

      clearAutoRunTimer()
      void executeRun(modelNowRef.current)
    }, [clearAutoRunTimer, code, executeRun, runtimeState])

    useEffect(() => {
      scheduleAutoRunRef.current = scheduleAutoRun
    }, [scheduleAutoRun])

    const handleNowStep = useCallback(
      (delta: -1 | 1) => {
        if (delta < 0 && !canStepNowPrev) return
        if (delta > 0 && !canStepNowNext) return
        if (isPlayingRef.current) {
          isPlayingRef.current = false
          setIsPlaying(false)
        }
        updateModelNow(addQuarters(modelNowRef.current, delta))
        scheduleAutoRun({ fast: true })
      },
      [canStepNowNext, canStepNowPrev, scheduleAutoRun, updateModelNow],
    )

    const handleNowInputChange = useCallback(
      (value: string) => {
        if (!value) return
        const parsed = new Date(value)
        if (Number.isNaN(parsed.getTime())) return
        if (isPlayingRef.current) {
          isPlayingRef.current = false
          setIsPlaying(false)
        }
        updateModelNow(parsed)
        scheduleAutoRun()
      },
      [scheduleAutoRun, updateModelNow],
    )

    const handleRun = useCallback(() => {
      clearAutoRunTimer()
      void executeRun(modelNowRef.current)
    }, [clearAutoRunTimer, executeRun])

    const stopPlayback = useCallback(() => {
      if (playTimerRef.current !== null) {
        window.clearInterval(playTimerRef.current)
        playTimerRef.current = null
      }
      isPlayingRef.current = false
      setIsPlaying(false)
    }, [])

    const togglePlayback = useCallback(() => {
      if (runtimeState === 'error') return

      if (isPlayingRef.current) {
        stopPlayback()
        return
      }

      const source = (editorRef.current?.getValue() ?? code).trim()
      if (!source) return

      let startNow = modelNowRef.current
      if (startNow.getTime() >= nowMax.getTime()) {
        startNow = nowMin
        updateModelNow(startNow)
      }

      isPlayingRef.current = true
      setIsPlaying(true)
      void executeRun(startNow)

      playTimerRef.current = window.setInterval(() => {
        const current = modelNowRef.current
        if (current.getTime() >= nowMax.getTime()) {
          stopPlayback()
          return
        }

        const next = clampModelNow(addQuarters(current, 1), nowMin, nowMax)
        updateModelNow(next)
        void executeRun(next)
      }, PLAY_STEP_MS)
    }, [code, executeRun, nowMax, nowMin, runtimeState, stopPlayback, updateModelNow])

    const nowStepRef = useRef(handleNowStep)
    useEffect(() => {
      nowStepRef.current = handleNowStep
    }, [handleNowStep])

    useEffect(() => {
      runRef.current = () => {
        void handleRun()
      }
    }, [handleRun])

    useEffect(() => {
      const onKey = (e: KeyboardEvent) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey) return

        const alt = e.altKey
        const key = e.key
        const isBracket = key === '[' || key === ']'
        const isAltBracket = alt && isBracket
        if (!isBracket) return

        if (!isAltBracket && (isEditableTarget(e.target) || isMonacoFocused(e.target))) return

        e.preventDefault()
        nowStepRef.current(key === '[' ? -1 : 1)
      }

      window.addEventListener('keydown', onKey)
      return () => window.removeEventListener('keydown', onKey)
    }, [])

    const handleMount = useCallback(
      (editorInstance: editor.IStandaloneCodeEditor, monaco: Monaco) => {
        defineCatalystMonacoTheme(monaco)
        monaco.editor.setTheme('catalyst')
        editorRef.current = editorInstance
        editorInstance.addCommand(
          monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter,
          () => {
            runRef.current?.()
          },
        )
        editorInstance.addCommand(monaco.KeyMod.Alt | monaco.KeyCode.BracketLeft, () => {
          nowStepRef.current(-1)
        })
        editorInstance.addCommand(monaco.KeyMod.Alt | monaco.KeyCode.BracketRight, () => {
          nowStepRef.current(1)
        })
      },
      [],
    )

    useEffect(() => {
      return () => {
        if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current)
        clearAutoRunTimer()
        stopPlayback()
      }
    }, [clearAutoRunTimer, stopPlayback])

    useEffect(() => {
      if (!isFullscreen) return
      document.body.classList.add('model-editor-fullscreen-open')
      const onKey = (e: KeyboardEvent) => {
        if (e.key !== 'Escape') return
        e.preventDefault()
        e.stopPropagation()
        onFullscreenChange?.(false)
      }
      window.addEventListener('keydown', onKey, true)
      return () => {
        document.body.classList.remove('model-editor-fullscreen-open')
        window.removeEventListener('keydown', onKey, true)
      }
    }, [isFullscreen, onFullscreenChange])

    useEffect(() => {
      if (isFullscreen && !prevFullscreenRef.current) {
        setParamsExpanded(false)
      }
      prevFullscreenRef.current = isFullscreen
    }, [isFullscreen])

    useEffect(() => {
      const id = window.requestAnimationFrame(() => {
        editorRef.current?.layout()
      })
      return () => window.cancelAnimationFrame(id)
    }, [isFullscreen, horizontalSplit, editorRatio])

    const handleParamChange = useCallback(
      (
        name: string,
        value: number | boolean | string,
        options?: { fast?: boolean; immediate?: boolean },
      ) => {
        setParamValues((prev) => {
          const next = { ...prev, [name]: value }
          paramValuesRef.current = next
          saveParamValues(next, ticker)
          return next
        })
        scheduleAutoRun(
          options?.immediate
            ? { immediate: true }
            : { debounceMs: PARAM_AUTO_RUN_DEBOUNCE_MS },
        )
      },
      [scheduleAutoRun, ticker],
    )

    const predictionBadge = useMemo(() => predictionTabBadge(predictions), [predictions])

    const statusLabel =
      runStatus === 'loading-runtime'
        ? 'Loading Python runtime…'
        : runStatus === 'loading-data'
          ? 'Loading data…'
          : runStatus === 'running'
            ? 'Running…'
            : runStatus === 'error'
              ? 'Error'
              : runStatus === 'done'
                ? 'Done'
                : null

    const asOfBar = (
      <div className={cn('model-asof-bar', isFullscreen && 'model-asof-bar--bottom')}>
        <div className="model-asof-header">
          <span className="model-asof-eyebrow">As of</span>
          <div className="model-asof-nav">
            <div className="model-asof-value-wrap">
              <span className="model-asof-value">{formatModelNow(modelNow)}</span>
              {isPlaying ? <span className="model-asof-playing">Playing</span> : null}
            </div>
            <div className="model-asof-btn-group">
              <Button
                type="button"
                variant="outline"
                size="xs"
                className="font-mono text-[10px] text-muted-foreground hover:text-tape disabled:opacity-40"
                onClick={() => handleNowStep(-1)}
                disabled={!canStepNowPrev}
                aria-label="Previous quarter"
                title="Previous quarter ([)"
              >
                <ChevronLeft className="size-3" />
                Prev
              </Button>
              <Button
                type="button"
                variant="outline"
                size="xs"
                className="font-mono text-[10px] text-muted-foreground hover:text-tape disabled:opacity-40"
                onClick={() => handleNowStep(1)}
                disabled={!canStepNowNext}
                aria-label="Next quarter"
                title="Next quarter (])"
              >
                Next
                <ChevronRight className="size-3" />
              </Button>
            </div>
          </div>
          <input
            type="datetime-local"
            value={toDatetimeLocalValue(modelNow)}
            onChange={(e) => handleNowInputChange(e.target.value)}
            onBlur={flushAutoRun}
            className="model-asof-datetime"
            aria-label="Valuation quarter"
            title="Quarter end date (snaps to Q1/Q2/Q3/Q4 end)"
          />
        </div>
      </div>
    )

    return (
        <div
          className={cn(
            'flex min-h-0 flex-1 flex-col overflow-hidden',
            isFullscreen && 'model-editor-fullscreen',
          )}
        >
        <div
          className={cn(
            'model-header',
            paramsExpanded && paramDefs.length > 0 && 'model-header--params-expanded',
          )}
        >
        <div className="model-rail-top">
        <div className="model-toolbar">
          {isFullscreen ? (
            <span className="model-fullscreen-focus-label">Focus</span>
          ) : null}
          <span className="shrink-0 font-mono text-[10px] text-muted-foreground">
            dcf_model.py
          </span>
          {runtimeState === 'loading' ? (
            <span className="shrink-0 font-mono text-[10px] text-muted-foreground/70">
              Loading runtime…
            </span>
          ) : null}
          {copied ? (
            <span className="shrink-0 font-mono text-[10px] text-tape">Copied</span>
          ) : null}
          <div className="ml-auto flex shrink-0 items-center gap-1">
            <Button
              type="button"
              variant="outline"
              size="xs"
              className="font-mono text-[10px] text-muted-foreground hover:text-tape disabled:opacity-40"
              onClick={handleRun}
              disabled={runtimeState === 'error'}
              aria-label="Run model"
              title="Run now (⌘↵)"
            >
              <Zap className="size-3" />
              Run
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              className={cn(
                'text-muted-foreground hover:text-tape disabled:opacity-40',
                isPlaying && 'bg-tape/10 text-tape',
              )}
              onClick={togglePlayback}
              disabled={runtimeState === 'error'}
              aria-label={isPlaying ? 'Pause timeline' : 'Play timeline'}
              title={isPlaying ? 'Pause timeline' : 'Play timeline'}
            >
              {isPlaying ? <Pause className="size-3" /> : <Play className="size-3" />}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              className="text-muted-foreground hover:text-tape"
              onClick={() => onFullscreenChange?.(!isFullscreen)}
              aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
              title={isFullscreen ? 'Exit fullscreen (Esc)' : 'Fullscreen'}
            >
              {isFullscreen ? (
                <Minimize2 className="size-3" />
              ) : (
                <Maximize2 className="size-3" />
              )}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              className="text-muted-foreground hover:text-tape"
              onClick={() => void handleCopy()}
              aria-label="Copy code"
              title="Copy"
            >
              <Copy className="size-3" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="xs"
              className="font-mono text-[10px] text-muted-foreground hover:text-foreground"
              onClick={handleReset}
              aria-label="Reset template"
              title="Replace editor with default showcase template"
            >
              <RotateCcw className="size-3" />
              Reset
            </Button>
          </div>
        </div>

        {!isFullscreen ? asOfBar : null}
        </div>

        <ModelParamControls
          defs={paramDefs}
          values={paramValues}
          onChange={handleParamChange}
          onCommit={flushAutoRun}
          expanded={paramsExpanded}
          onExpandedChange={setParamsExpanded}
        />
        </div>

        <div
          ref={splitContainerRef}
          className={cn(
            'model-workspace-body',
            horizontalSplit ? 'model-workspace-body--row' : 'model-workspace-body--column',
          )}
        >
          <div
            className="min-h-0 min-w-0 overflow-hidden"
            style={
              horizontalSplit
                ? {
                    flex: `${editorRatio} 1 0`,
                    minWidth: MIN_EDITOR_W,
                  }
                : {
                    flex: `${editorRatio} 1 0`,
                    minHeight: MIN_EDITOR_H,
                  }
            }
          >
            <Suspense fallback={<PaneLoading label="Loading editor…" />}>
              <MonacoEditor
                height="100%"
                language="python"
                theme="catalyst"
                value={code}
                onChange={handleChange}
                onMount={handleMount}
                options={{
                  fontFamily: '"IBM Plex Mono", ui-monospace, monospace',
                  fontSize: 12,
                  lineHeight: 20,
                  minimap: { enabled: false },
                  wordWrap: 'on',
                  scrollBeyondLastLine: false,
                  padding: { top: 8, bottom: 8 },
                  renderLineHighlight: 'line',
                  scrollbar: { verticalScrollbarSize: 8, horizontalScrollbarSize: 8 },
                  overviewRulerLanes: 0,
                  hideCursorInOverviewRuler: true,
                  automaticLayout: true,
                  tabSize: 4,
                  insertSpaces: true,
                }}
              />
            </Suspense>
          </div>

          <div
            role="separator"
            aria-orientation={horizontalSplit ? 'vertical' : 'horizontal'}
            aria-label="Resize editor and output"
            className={cn('shrink-0', horizontalSplit ? 'resize-handle' : 'resize-handle-vertical')}
            onMouseDown={startSplitDrag}
          />

          <div
            className="model-workspace-output flex min-h-0 min-w-0 flex-col overflow-hidden bg-[var(--panel-c)]"
            style={
              horizontalSplit
                ? {
                    flex: `${1 - editorRatio} 1 0`,
                    minWidth: MIN_OUTPUT_W,
                  }
                : {
                    flex: `${1 - editorRatio} 1 0`,
                    minHeight: MIN_OUTPUT_H,
                  }
            }
          >
            <div className="flex items-center gap-2 border-b border-border/40 px-2 py-1">
              <div className="flex items-center gap-0.5">
                <button
                  type="button"
                  className={cn(
                    'rounded px-2 py-0.5 font-mono text-[10px] transition-colors',
                    outputTab === 'logs'
                      ? 'bg-tape/12 text-tape'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                  onClick={() => handleOutputTabChange('logs')}
                >
                  Logs
                </button>
                <button
                  type="button"
                  className={cn(
                    'rounded px-2 py-0.5 font-mono text-[10px] transition-colors',
                    outputTab === 'predictions'
                      ? 'bg-tape/12 text-tape'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                  onClick={() => handleOutputTabChange('predictions')}
                >
                  Predictions
                  {predictionBadge ? (
                    <span className="ml-1 text-muted-foreground/80">({predictionBadge})</span>
                  ) : null}
                </button>
              </div>
              {statusLabel ? (
                <span
                  className={cn(
                    'font-mono text-[10px]',
                    runStatus === 'error'
                      ? 'text-destructive'
                      : runStatus === 'loading-runtime' ||
                          runStatus === 'loading-data' ||
                          runStatus === 'running'
                        ? 'text-tape'
                        : 'text-muted-foreground',
                  )}
                >
                  {statusLabel}
                </span>
              ) : null}
              <div className="ml-auto flex items-center gap-1">
                {outputTab === 'logs' ? (
                  <>
                    {logsCopied ? (
                      <span className="font-mono text-[10px] text-tape">Copied</span>
                    ) : null}
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      className="text-muted-foreground hover:text-foreground disabled:opacity-40"
                      onClick={() => void handleCopyLogs()}
                      disabled={!stdout && !stderr}
                      aria-label="Copy logs"
                      title="Copy logs"
                    >
                      <Copy className="size-3" />
                    </Button>
                  </>
                ) : null}
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  className="text-muted-foreground hover:text-foreground disabled:opacity-40"
                  onClick={handleClearLogs}
                  disabled={!stdout && !stderr && !predictions.length && !derived.length && runStatus === 'idle'}
                  aria-label="Clear output"
                  title="Clear output"
                >
                <Trash2 className="size-3" />
              </Button>
              </div>
            </div>

            <div className="relative min-h-0 flex-1 overflow-auto p-2">
              <div className={cn(outputTab !== 'logs' && 'hidden')}>
                {runStatus === 'loading-runtime' && !stdout && !stderr ? (
                  <p className="font-mono text-[11px] text-muted-foreground">
                    Loading Python runtime…
                  </p>
                ) : null}
                {runStatus === 'loading-data' && !stdout && !stderr ? (
                  <p className="font-mono text-[11px] text-tape">Loading XBRL & macro data…</p>
                ) : null}
                {runStatus === 'running' && !stdout && !stderr ? (
                  <p className="font-mono text-[11px] text-tape">Running…</p>
                ) : null}
                {stdout ? (
                  <pre className="model-log-output font-mono text-[11px] leading-relaxed text-foreground">
                    {stdout}
                  </pre>
                ) : null}
                {stderr ? (
                  <pre
                    className={cn(
                      'model-log-output font-mono text-[11px] leading-relaxed',
                      stdout ? 'mt-2' : '',
                      'text-destructive',
                    )}
                  >
                    {stderr}
                  </pre>
                ) : null}
                {runStatus === 'idle' && !stdout && !stderr ? (
                  <p className="font-mono text-[11px] text-muted-foreground/70">
                    Model output appears here automatically.
                  </p>
                ) : null}
                <div ref={logEndRef} />
              </div>
              <div className={cn('flex h-full flex-col', outputTab !== 'predictions' && 'hidden')}>
                <ModelDerivedVars derived={derived} className="shrink-0" />
                <ModelPredictionsChart
                  predictions={predictions}
                  actuals={actuals}
                  selectedConcept={selectedPredictionConcept}
                  onSelectedConceptChange={setSelectedPredictionConcept}
                  className={cn('min-h-0 flex-1', isFullscreen ? 'min-h-[200px]' : 'min-h-[120px]')}
                />
              </div>
            </div>
          </div>
        </div>

        {isFullscreen ? <div className="model-rail-bottom">{asOfBar}</div> : null}
      </div>
    )
  },
)
