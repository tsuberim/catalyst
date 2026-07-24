import type { PyodideInterface } from 'pyodide'
import type {
  ErpSnapshot,
  ModelActual,
  ModelDerived,
  ModelParamDef,
  ModelParamValues,
  ModelPrediction,
} from '@/lib/types'
import {
  assertSandboxPrefetch,
  buildXbrlSnapshot,
  enrichPredictions,
  erpSnapshotForPython,
  extractActualsForCompare,
  extractXbrlConceptsFromCode,
  fetchMacroSummary,
  macroTablesForPythonRun,
  type XbrlSnapshot,
} from '@/lib/model-sandbox'
import {
  collectDerived,
  collectParams,
  collectPredictions,
  injectSandbox,
} from '@/lib/pyodide-sandbox'

const RUN_TIMEOUT_MS = 30_000
const LOAD_TIMEOUT_MS = 60_000

export type PythonRunResult = {
  stdout: string
  stderr: string
  timedOut: boolean
  predictions: ModelPrediction[]
  actuals: ModelActual[]
  derived: ModelDerived[]
  params: ModelParamDef[]
}

export type PythonRunOptions = {
  onLoadingRuntime?: () => void
  onRunning?: () => void
  onLoadingData?: () => void
  /** Valuation datetime injected as global `NOW` (Python datetime) before user code runs. */
  now?: Date
  ticker?: string | null
  paramValues?: ModelParamValues
}

export type PyodideLoadState = 'idle' | 'loading' | 'ready' | 'error'

let pyodidePromise: Promise<PyodideInterface> | null = null
let loadState: PyodideLoadState = 'idle'
const loadListeners = new Set<(state: PyodideLoadState) => void>()

function setLoadState(state: PyodideLoadState) {
  loadState = state
  for (const fn of loadListeners) fn(state)
}

export function getPyodideLoadState(): PyodideLoadState {
  return loadState
}

export function subscribePyodideLoadState(
  listener: (state: PyodideLoadState) => void,
): () => void {
  loadListeners.add(listener)
  listener(loadState)
  return () => loadListeners.delete(listener)
}

function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  return Promise.race([
    promise,
    new Promise<never>((_, reject) => {
      window.setTimeout(() => reject(new Error(message)), ms)
    }),
  ])
}

function pyodideIndexUrl(version: string): string {
  if (import.meta.env.DEV) {
    return '/node_modules/pyodide/'
  }
  return `https://cdn.jsdelivr.net/pyodide/v${version}/full/`
}

async function loadPyodideRuntime(): Promise<PyodideInterface> {
  const { loadPyodide, version } = await import('pyodide')
  return withTimeout(
    loadPyodide({ indexURL: pyodideIndexUrl(version) }),
    LOAD_TIMEOUT_MS,
    `Failed to load Python runtime within ${LOAD_TIMEOUT_MS / 1000}s. Check your network connection and try again.`,
  )
}

function startPyodideLoad(onStart?: () => void): Promise<PyodideInterface> {
  if (!pyodidePromise) {
    onStart?.()
    setLoadState('loading')
    pyodidePromise = loadPyodideRuntime()
      .then((pyodide) => {
        setLoadState('ready')
        return pyodide
      })
      .catch((err) => {
        pyodidePromise = null
        setLoadState('error')
        throw err
      })
  }
  return pyodidePromise
}

/** Begin loading Pyodide in the background; safe to call multiple times. */
export function preloadPyodide(): Promise<PyodideInterface> {
  return startPyodideLoad()
}

async function prepareSandboxData(
  code: string,
  ticker: string | null | undefined,
  now: Date,
): Promise<{
  snapshot: XbrlSnapshot
  erpSnapshot: ErpSnapshot
  erpSeries: Record<string, unknown>[]
  macroTables: ReturnType<typeof macroTablesForPythonRun>
}> {
  assertSandboxPrefetch(code, ticker)

  const macroSummary = await fetchMacroSummary()
  const erpSnapshot = macroSummary.erp
  const erpSeries = erpSnapshotForPython(erpSnapshot, now)
  const macroTables = macroTablesForPythonRun(macroSummary)

  const normalizedTicker = ticker?.trim()
  if (!normalizedTicker) {
    return { snapshot: new Map(), erpSnapshot, erpSeries, macroTables }
  }

  const concepts = extractXbrlConceptsFromCode(code)
  const snapshot = concepts.length
    ? await buildXbrlSnapshot(normalizedTicker, concepts)
    : new Map()

  return { snapshot, erpSnapshot, erpSeries, macroTables }
}

export async function runPythonCode(
  code: string,
  options?: PythonRunOptions,
): Promise<PythonRunResult> {
  let pyodide: PyodideInterface
  try {
    pyodide = await startPyodideLoad(options?.onLoadingRuntime)
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    return {
      stdout: '',
      stderr: message,
      timedOut: false,
      predictions: [],
      actuals: [],
      derived: [],
      params: [],
    }
  }

  options?.onRunning?.()

  let stdout = ''
  let stderr = ''
  let timedOut = false
  let predictions: ModelPrediction[] = []
  let actuals: ModelActual[] = []
  let derived: ModelDerived[] = []
  let params: ModelParamDef[] = []
  const now = options?.now ?? new Date()
  let snapshot: XbrlSnapshot = new Map()

  const captureStream = (append: (chunk: string) => void) => (buffer: Uint8Array) => {
    append(new TextDecoder().decode(buffer))
    return buffer.length
  }
  pyodide.setStdout({ write: captureStream((chunk) => { stdout += chunk }) })
  pyodide.setStderr({ write: captureStream((chunk) => { stderr += chunk }) })

  let timeoutId: number | undefined

  const timeoutPromise = new Promise<never>((_, reject) => {
    timeoutId = window.setTimeout(() => {
      timedOut = true
      reject(new Error('Execution timed out after 30 seconds.'))
    }, RUN_TIMEOUT_MS)
  })

  let sandboxReady = false
  try {
    options?.onLoadingData?.()
    const prepared = await prepareSandboxData(
      code,
      options?.ticker,
      now,
    )
    snapshot = prepared.snapshot
    const { erpSnapshot, erpSeries, macroTables } = prepared
    await injectSandbox(pyodide, {
      now,
      ticker: options?.ticker,
      xbrlSnapshot: snapshot,
      erpSeries,
      macroTables,
      erpSnapshot,
      paramValues: options?.paramValues,
    })
    sandboxReady = true
    await Promise.race([
      pyodide.runPythonAsync(code, { globals: pyodide.globals }),
      timeoutPromise,
    ])
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    stderr = stderr ? `${stderr}\n${message}` : message
  } finally {
    if (timeoutId !== undefined) window.clearTimeout(timeoutId)
    if (sandboxReady) {
      try {
        predictions = enrichPredictions(await collectPredictions(pyodide), now)
        actuals = extractActualsForCompare(snapshot, predictions)
        derived = await collectDerived(pyodide)
        params = await collectParams(pyodide)
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err)
        stderr = stderr ? `${stderr}\n${message}` : message
      }
    }
  }

  return { stdout, stderr, timedOut, predictions, actuals, derived, params }
}
