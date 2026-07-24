import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MutableRefObject,
  type ReactNode,
} from 'react'
import { ChevronDown, ChevronRight } from 'lucide-react'
import { cn } from '@/lib/utils'

type JsonTreeViewProps = {
  json: string
  searchQuery?: string
  activeMatchIndex?: number
  onMatchesChange?: (count: number) => void
}

type JsonValue = null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue }

type ParsedJson = {
  value: JsonValue | null
  error: string | null
}

type MatchCounter = {
  next: () => number
}

function pathKey(path: number[]): string {
  return path.join(':')
}

function parseJsonDocument(json: string): ParsedJson {
  try {
    const value = JSON.parse(json) as JsonValue
    return { value, error: null }
  } catch (err) {
    return {
      value: null,
      error: err instanceof Error ? err.message : 'Invalid JSON',
    }
  }
}

function countTextMatches(text: string, query: string): number {
  if (!query) return 0
  const lower = text.toLowerCase()
  const needle = query.toLowerCase()
  let count = 0
  let idx = lower.indexOf(needle)
  while (idx !== -1) {
    count++
    idx = lower.indexOf(needle, idx + needle.length)
  }
  return count
}

function countJsonMatches(value: JsonValue, query: string): number {
  if (!query) return 0
  if (value === null) return countTextMatches('null', query)
  if (typeof value === 'boolean') return countTextMatches(String(value), query)
  if (typeof value === 'number') return countTextMatches(String(value), query)
  if (typeof value === 'string') return countTextMatches(value, query)
  if (Array.isArray(value)) {
    return value.reduce<number>((sum, item) => sum + countJsonMatches(item, query), 0)
  }
  return Object.entries(value).reduce<number>(
    (sum, [key, item]) => sum + countTextMatches(key, query) + countJsonMatches(item, query),
    0,
  )
}

function jsonValueMatches(value: JsonValue, query: string): boolean {
  if (!query) return false
  const needle = query.toLowerCase()
  if (value === null) return 'null'.includes(needle)
  if (typeof value === 'boolean') return String(value).toLowerCase().includes(needle)
  if (typeof value === 'number') return String(value).toLowerCase().includes(needle)
  if (typeof value === 'string') return value.toLowerCase().includes(needle)
  if (Array.isArray(value)) return value.some((item) => jsonValueMatches(item, query))
  return Object.entries(value).some(
    ([key, item]) => key.toLowerCase().includes(needle) || jsonValueMatches(item, query),
  )
}

function collectExpandPaths(value: JsonValue, path: number[], query: string, out: Set<string>): boolean {
  if (!query) return false
  let matches = jsonValueMatches(value, query)

  if (Array.isArray(value)) {
    let childMatches = false
    value.forEach((item, i) => {
      if (collectExpandPaths(item, [...path, i], query, out)) childMatches = true
    })
    if (childMatches) {
      out.add(pathKey(path))
      matches = true
    }
  } else if (value !== null && typeof value === 'object') {
    let childMatches = false
    Object.values(value).forEach((item, i) => {
      if (collectExpandPaths(item, [...path, i], query, out)) childMatches = true
    })
    if (childMatches) {
      out.add(pathKey(path))
      matches = true
    }
  }

  return matches
}

function collectDefaultCollapsed(value: JsonValue, path: number[], depth: number, out: Set<string>): void {
  if (depth > 0 && (Array.isArray(value) || (value !== null && typeof value === 'object'))) {
    out.add(pathKey(path))
  }
  if (Array.isArray(value)) {
    value.forEach((item, i) => {
      if (Array.isArray(item) || (item !== null && typeof item === 'object')) {
        collectDefaultCollapsed(item, [...path, i], depth + 1, out)
      }
    })
    return
  }
  if (value !== null && typeof value === 'object') {
    Object.values(value).forEach((item, i) => {
      if (Array.isArray(item) || (item !== null && typeof item === 'object')) {
        collectDefaultCollapsed(item, [...path, i], depth + 1, out)
      }
    })
  }
}

function collectAllBranchPaths(value: JsonValue, path: number[], out: Set<string>): void {
  if (!Array.isArray(value) && (value === null || typeof value !== 'object')) return
  out.add(pathKey(path))
  if (Array.isArray(value)) {
    value.forEach((item, i) => {
      if (Array.isArray(item) || (item !== null && typeof item === 'object')) {
        collectAllBranchPaths(item, [...path, i], out)
      }
    })
    return
  }
  Object.values(value).forEach((item, i) => {
    if (Array.isArray(item) || (item !== null && typeof item === 'object')) {
      collectAllBranchPaths(item, [...path, i], out)
    }
  })
}

function highlightParts(
  text: string,
  query: string,
  activeMatchIndex: number,
  counter: MatchCounter,
  matchRefs: MutableRefObject<(HTMLElement | null)[]>,
): ReactNode[] {
  if (!query) return [text]

  const lower = text.toLowerCase()
  const needle = query.toLowerCase()
  const parts: ReactNode[] = []
  let last = 0
  let idx = lower.indexOf(needle)

  while (idx !== -1) {
    if (idx > last) parts.push(text.slice(last, idx))
    const matchIndex = counter.next()
    parts.push(
      <mark
        key={`m-${matchIndex}`}
        ref={(el) => {
          matchRefs.current[matchIndex] = el
        }}
        className={cn(
          'report-highlight',
          activeMatchIndex === matchIndex && 'report-highlight-active',
        )}
      >
        {text.slice(idx, idx + query.length)}
      </mark>,
    )
    last = idx + query.length
    idx = lower.indexOf(needle, last)
  }

  if (last < text.length) parts.push(text.slice(last))
  return parts
}

type JsonNodeProps = {
  value: JsonValue
  path: number[]
  depth: number
  propertyKey?: string
  query: string
  activeMatchIndex: number
  collapsed: Set<string>
  forceExpanded: Set<string>
  onToggle: (key: string) => void
  counter: MatchCounter
  matchRefs: MutableRefObject<(HTMLElement | null)[]>
  trailingComma?: boolean
}

function isBranch(value: JsonValue): value is JsonValue[] | { [key: string]: JsonValue } {
  return value !== null && typeof value === 'object'
}

function JsonPrimitive({
  value,
  query,
  activeMatchIndex,
  counter,
  matchRefs,
}: {
  value: null | boolean | number | string
  query: string
  activeMatchIndex: number
  counter: MatchCounter
  matchRefs: MutableRefObject<(HTMLElement | null)[]>
}) {
  if (value === null) {
    return (
      <span className="report-json-null">
        {highlightParts('null', query, activeMatchIndex, counter, matchRefs)}
      </span>
    )
  }
  if (typeof value === 'boolean') {
    return (
      <span className="report-json-bool">
        {highlightParts(String(value), query, activeMatchIndex, counter, matchRefs)}
      </span>
    )
  }
  if (typeof value === 'number') {
    return (
      <span className="report-json-number">
        {highlightParts(String(value), query, activeMatchIndex, counter, matchRefs)}
      </span>
    )
  }
  return (
    <span className="report-json-string">
      &quot;
      {highlightParts(value, query, activeMatchIndex, counter, matchRefs)}
      &quot;
    </span>
  )
}

function JsonNode({
  value,
  path,
  depth,
  propertyKey,
  query,
  activeMatchIndex,
  collapsed,
  forceExpanded,
  onToggle,
  counter,
  matchRefs,
  trailingComma = false,
}: JsonNodeProps) {
  const key = pathKey(path)
  const expanded = forceExpanded.has(key) || !collapsed.has(key)

  if (!isBranch(value)) {
    return (
      <div className="report-tree-node">
        <div className="report-tree-row" style={{ paddingLeft: `${depth}rem` }}>
          <span className="report-tree-toggle-spacer" aria-hidden />
          {propertyKey != null ? (
            <>
              <span className="report-json-key">&quot;</span>
              <span className="report-json-key">
                {highlightParts(propertyKey, query, activeMatchIndex, counter, matchRefs)}
              </span>
              <span className="report-json-key">&quot;</span>
              <span className="report-json-punct">: </span>
            </>
          ) : null}
          <JsonPrimitive
            value={value}
            query={query}
            activeMatchIndex={activeMatchIndex}
            counter={counter}
            matchRefs={matchRefs}
          />
          {trailingComma ? <span className="report-json-punct">,</span> : null}
        </div>
      </div>
    )
  }

  const isArray = Array.isArray(value)
  const entries = isArray
    ? value.map((item, i) => ({ key: String(i), value: item, index: i }))
    : Object.entries(value).map(([entryKey, entryValue], i) => ({
        key: entryKey,
        value: entryValue,
        index: i,
      }))
  const open = isArray ? '[' : '{'
  const close = isArray ? ']' : '}'
  const hasBranches = entries.length > 0

  return (
    <div className="report-tree-node">
      <div className="report-tree-row" style={{ paddingLeft: `${depth}rem` }}>
        {hasBranches ? (
          <button
            type="button"
            className="report-tree-toggle"
            onClick={() => onToggle(key)}
            aria-expanded={expanded}
            aria-label={expanded ? 'Collapse' : 'Expand'}
          >
            {expanded ? <ChevronDown className="size-3" /> : <ChevronRight className="size-3" />}
          </button>
        ) : (
          <span className="report-tree-toggle-spacer" aria-hidden />
        )}
        {propertyKey != null ? (
          <>
            <span className="report-json-key">&quot;</span>
            <span className="report-json-key">
              {highlightParts(propertyKey, query, activeMatchIndex, counter, matchRefs)}
            </span>
            <span className="report-json-key">&quot;</span>
            <span className="report-json-punct">: </span>
          </>
        ) : null}
        <span className="report-json-punct">
          {open}
          {!expanded && hasBranches ? ' …' : ''}
          {!expanded && hasBranches ? close : ''}
          {!hasBranches ? close : ''}
        </span>
        {trailingComma ? <span className="report-json-punct">,</span> : null}
      </div>
      {hasBranches && expanded ? (
        <>
          {entries.map((entry, i) => (
            <JsonNode
              key={`${key}-${entry.key}`}
              value={entry.value}
              path={[...path, entry.index]}
              depth={depth + 1}
              propertyKey={isArray ? undefined : entry.key}
              query={query}
              activeMatchIndex={activeMatchIndex}
              collapsed={collapsed}
              forceExpanded={forceExpanded}
              onToggle={onToggle}
              counter={counter}
              matchRefs={matchRefs}
              trailingComma={i < entries.length - 1}
            />
          ))}
          <div className="report-tree-row" style={{ paddingLeft: `${depth}rem` }}>
            <span className="report-tree-toggle-spacer" aria-hidden />
            <span className="report-json-punct">{close}</span>
          </div>
        </>
      ) : null}
    </div>
  )
}

function highlightJsonFallback(json: string): ReactNode[] {
  const token =
    /("(?:\\.|[^"\\])*"\s*:)|("(?:\\.|[^"\\])*")|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)|(\btrue\b|\bfalse\b)|(\bnull\b)/g
  const parts: ReactNode[] = []
  let last = 0
  let match: RegExpExecArray | null
  let i = 0

  while ((match = token.exec(json)) !== null) {
    if (match.index > last) parts.push(json.slice(last, match.index))
    const [raw, key, , num, bool, nil] = match
    let className = 'report-json-string'
    if (key) className = 'report-json-key'
    else if (num) className = 'report-json-number'
    else if (bool) className = 'report-json-bool'
    else if (nil) className = 'report-json-null'
    parts.push(
      <span key={`t-${i++}`} className={className}>
        {raw}
      </span>,
    )
    last = match.index + raw.length
  }

  if (last < json.length) parts.push(json.slice(last))
  return parts
}

export function JsonTreeView({
  json,
  searchQuery = '',
  activeMatchIndex = -1,
  onMatchesChange,
}: JsonTreeViewProps) {
  const { value, error } = useMemo(() => parseJsonDocument(json), [json])
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set())
  const matchRefs = useRef<(HTMLElement | null)[]>([])
  const query = searchQuery.trim()

  useEffect(() => {
    if (value == null) return
    const initial = new Set<string>()
    collectDefaultCollapsed(value, [0], 0, initial)
    setCollapsed(initial)
  }, [value])

  const forceExpanded = useMemo(() => {
    if (value == null || !query) return new Set<string>()
    const paths = new Set<string>()
    collectExpandPaths(value, [0], query, paths)
    return paths
  }, [value, query])

  const matchCount = useMemo(() => {
    if (value == null || !query) return 0
    return countJsonMatches(value, query)
  }, [value, query])

  useEffect(() => {
    onMatchesChange?.(matchCount)
  }, [matchCount, onMatchesChange])

  useEffect(() => {
    if (activeMatchIndex < 0) return
    matchRefs.current[activeMatchIndex]?.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }, [activeMatchIndex, matchCount, query, collapsed, forceExpanded])

  const toggle = useCallback((key: string) => {
    setCollapsed((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }, [])

  const expandAll = useCallback(() => {
    setCollapsed(new Set())
  }, [])

  const collapseAll = useCallback(() => {
    if (value == null) return
    const next = new Set<string>()
    collectAllBranchPaths(value, [0], next)
    setCollapsed(next)
  }, [value])

  let counterIndex = 0
  const counter: MatchCounter = {
    next: () => counterIndex++,
  }
  matchRefs.current = []

  if (error || value == null) {
    return (
      <div className="report-tree-fallback">
        <p className="report-tree-error font-mono text-[12px] text-destructive">{error}</p>
        <pre className="report-tree-raw">{highlightJsonFallback(json)}</pre>
      </div>
    )
  }

  return (
    <div className="report-tree-view">
      <div className="report-tree-toolbar">
        <button type="button" className="report-tree-tool" onClick={expandAll}>
          Expand all
        </button>
        <button type="button" className="report-tree-tool" onClick={collapseAll}>
          Collapse all
        </button>
      </div>
      <div className="report-tree-nodes">
        <JsonNode
          value={value}
          path={[0]}
          depth={0}
          query={query}
          activeMatchIndex={activeMatchIndex}
          collapsed={collapsed}
          forceExpanded={forceExpanded}
          onToggle={toggle}
          counter={counter}
          matchRefs={matchRefs}
        />
      </div>
    </div>
  )
}
