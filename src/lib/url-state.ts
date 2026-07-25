import { DEFAULT_FORM_FILTERS } from '@/lib/mock-data'

export type SidebarTab = 'files' | 'xbrl' | 'model'
export type LeftPaneTab = 'filings' | 'news' | 'market' | 'macro'
export type ReportDocView = 'document' | 'markdown' | 'facts'

export type LinkedConcept = {
  taxonomy: string
  concept: string
}

export type AppUrlState = {
  /** Landing page search query */
  q?: string
  /** Detail view ticker symbol */
  ticker?: string
  accession?: string
  file?: string
  xbrl?: LinkedConcept
  tab?: SidebarTab
  /** Left pane tab (filings list vs news timeline) */
  left?: LeftPaneTab
  /** Company panel collapsed (default true) */
  company?: boolean
  /** Right sidebar collapsed (default false) */
  sidebar?: boolean
  /** Form type multi-select (default 10-K, 10-Q, 8-K) */
  forms?: string[]
  /** Filings filed-year filter */
  filed?: string
  /** Filings report-year filter */
  report?: string
  /** XBRL concept filter query (distinct from linked `xbrl` concept) */
  xbrlQ?: string
  /** Submission files filter query */
  fileQ?: string
  /** Selected news item id (news timeline) */
  news?: number
  /** Model editor focus (fullscreen) mode */
  focus?: boolean
  /** Center report pane view (document, markdown, or facts) */
  docView?: ReportDocView
  /** Markdown chunk to scroll to (1-based display number) */
  chunk?: number
  /** Quote substring to highlight in document */
  highlight?: string
}

const DEFAULT_COMPANY_COLLAPSED = true
const DEFAULT_XBRL_COLLAPSED = false
const DEFAULT_TAB: SidebarTab = 'files'
const DEFAULT_LEFT_TAB: LeftPaneTab = 'filings'
const DEFAULT_DOC_VIEW: ReportDocView = 'document'

export function parseXbrlParam(value: string): LinkedConcept | null {
  const idx = value.indexOf(':')
  if (idx <= 0) return null
  return {
    taxonomy: value.slice(0, idx),
    concept: value.slice(idx + 1),
  }
}

export function formatXbrlParam(concept: LinkedConcept): string {
  return `${concept.taxonomy}:${concept.concept}`
}

function parseBoolParam(value: string | null): boolean | undefined {
  if (value === '1' || value === 'true') return true
  if (value === '0' || value === 'false') return false
  return undefined
}

function formsEqual(a: string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false
  const sortedA = [...a].sort()
  const sortedB = [...b].sort()
  return sortedA.every((v, i) => v === sortedB[i])
}

export function parseAppUrl(
  loc: Pick<Location, 'pathname' | 'search'> = window.location,
): AppUrlState {
  const state: AppUrlState = {}
  const params = new URLSearchParams(loc.search)

  const q = params.get('q')
  if (q) state.q = q

  const tickerMatch = loc.pathname.match(/^\/ticker\/([^/]+)\/?$/)
  if (tickerMatch) {
    state.ticker = decodeURIComponent(tickerMatch[1])
  } else {
    const tickerParam = params.get('ticker')
    if (tickerParam) state.ticker = tickerParam
  }

  const accession = params.get('accession')
  if (accession) state.accession = accession

  const file = params.get('file')
  if (file) state.file = file

  const xbrl = params.get('xbrl')
  if (xbrl) {
    const parsed = parseXbrlParam(xbrl)
    if (parsed) state.xbrl = parsed
  } else {
    const taxonomy = params.get('taxonomy')
    const concept = params.get('concept')
    if (taxonomy && concept) state.xbrl = { taxonomy, concept }
  }

  const tab = params.get('tab')
  if (tab === 'files' || tab === 'xbrl' || tab === 'model') state.tab = tab

  const left = params.get('left')
  if (left === 'filings' || left === 'news' || left === 'market' || left === 'macro') {
    state.left = left
  } else if (left === 'events') {
    state.left = 'news'
  }

  const company = parseBoolParam(params.get('company'))
  if (company !== undefined) state.company = company

  const sidebar = parseBoolParam(params.get('sidebar'))
  if (sidebar !== undefined) state.sidebar = sidebar

  const forms = params.get('forms')
  if (forms) {
    const list = forms
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
    if (list.length) state.forms = list
  }

  const filed = params.get('filed')
  if (filed) state.filed = filed

  const report = params.get('report')
  if (report) state.report = report

  const xbrlQ = params.get('xbrlQ')
  if (xbrlQ) state.xbrlQ = xbrlQ

  const fileQ = params.get('fileQ')
  if (fileQ) state.fileQ = fileQ

  const news = params.get('news')
  if (news) {
    const id = Number(news)
    if (Number.isFinite(id)) state.news = id
  }

  const focus = parseBoolParam(params.get('focus'))
  if (focus !== undefined) state.focus = focus

  const docView = params.get('docView')
  if (docView === 'document' || docView === 'markdown' || docView === 'facts') {
    state.docView = docView
  }

  const chunk = params.get('chunk')
  if (chunk) {
    const n = Number(chunk)
    if (Number.isFinite(n) && n >= 1) state.chunk = Math.floor(n)
  }

  const highlight = params.get('highlight')
  if (highlight) state.highlight = highlight

  return state
}

export function buildAppPath(state: AppUrlState): string {
  if (state.ticker) {
    return `/ticker/${encodeURIComponent(state.ticker)}`
  }
  return '/'
}

export function buildAppSearch(state: AppUrlState): string {
  const params = new URLSearchParams()

  if (!state.ticker && state.q) {
    params.set('q', state.q)
  }

  if (state.accession) params.set('accession', state.accession)
  if (state.file) params.set('file', state.file)
  if (state.xbrl) params.set('xbrl', formatXbrlParam(state.xbrl))
  if (state.tab && state.tab !== DEFAULT_TAB) params.set('tab', state.tab)
  if (state.left && state.left !== DEFAULT_LEFT_TAB) params.set('left', state.left)
  if (state.company !== undefined && state.company !== DEFAULT_COMPANY_COLLAPSED) {
    params.set('company', state.company ? '1' : '0')
  }
  if (state.sidebar !== undefined && state.sidebar !== DEFAULT_XBRL_COLLAPSED) {
    params.set('sidebar', state.sidebar ? '1' : '0')
  }
  if (state.forms && !formsEqual(state.forms, DEFAULT_FORM_FILTERS)) {
    params.set('forms', state.forms.join(','))
  }
  if (state.filed) params.set('filed', state.filed)
  if (state.report) params.set('report', state.report)
  if (state.xbrlQ) params.set('xbrlQ', state.xbrlQ)
  if (state.fileQ) params.set('fileQ', state.fileQ)
  if (state.news != null) params.set('news', String(state.news))
  if (state.focus) params.set('focus', '1')
  if (state.docView && state.docView !== DEFAULT_DOC_VIEW) {
    params.set('docView', state.docView)
  }
  if (state.chunk != null) params.set('chunk', String(state.chunk))
  if (state.highlight) params.set('highlight', state.highlight)

  const search = params.toString()
  return search ? `?${search}` : ''
}

export function buildAppUrl(state: AppUrlState): string {
  return buildAppPath(state) + buildAppSearch(state)
}

export function currentAppUrl(): string {
  return window.location.pathname + window.location.search
}

export function replaceAppUrl(state: AppUrlState): void {
  const url = buildAppUrl(state)
  if (url !== currentAppUrl()) {
    window.history.replaceState(state, '', url)
  }
}

export function pushAppUrl(state: AppUrlState): void {
  const url = buildAppUrl(state)
  if (url !== currentAppUrl()) {
    window.history.pushState(state, '', url)
  }
}
