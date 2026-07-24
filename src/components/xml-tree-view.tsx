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
import { looksLikeHtml } from '@/lib/document-kind'
import { cn } from '@/lib/utils'

type XmlTreeViewProps = {
  xml: string
  searchQuery?: string
  activeMatchIndex?: number
  onMatchesChange?: (count: number) => void
  onViewAsHtml?: (html: string) => void
}

type ParsedXml = {
  doc: Document | null
  error: string | null
}

function pathKey(path: number[]): string {
  return path.join(':')
}

function parseXmlDocument(xml: string): ParsedXml {
  const parser = new DOMParser()
  const doc = parser.parseFromString(xml, 'application/xml')
  const parseError = doc.querySelector('parsererror')
  if (parseError) {
    return { doc: null, error: parseError.textContent?.trim() || 'Invalid XML' }
  }
  if (!doc.documentElement) {
    return { doc: null, error: 'Empty document' }
  }
  return { doc, error: null }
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

function countNodeMatches(node: Node, query: string): number {
  if (!query) return 0
  let count = 0
  if (node.nodeType === Node.ELEMENT_NODE) {
    const el = node as Element
    count += countTextMatches(el.tagName, query)
    for (const attr of el.attributes) {
      count += countTextMatches(attr.name, query)
      count += countTextMatches(attr.value, query)
    }
  } else if (node.nodeType === Node.TEXT_NODE || node.nodeType === Node.COMMENT_NODE) {
    count += countTextMatches(node.textContent ?? '', query)
  }
  node.childNodes.forEach((child) => {
    count += countNodeMatches(child, query)
  })
  return count
}

function collectExpandPaths(node: Node, path: number[], query: string, out: Set<string>): boolean {
  const needle = query.toLowerCase()
  let matches = false

  if (node.nodeType === Node.ELEMENT_NODE) {
    const el = node as Element
    if (el.tagName.toLowerCase().includes(needle)) matches = true
    for (const attr of el.attributes) {
      if (
        attr.name.toLowerCase().includes(needle) ||
        attr.value.toLowerCase().includes(needle)
      ) {
        matches = true
        break
      }
    }
  } else if (node.nodeType === Node.TEXT_NODE) {
    const text = node.textContent?.trim()
    if (text && text.toLowerCase().includes(needle)) matches = true
  } else if (node.nodeType === Node.COMMENT_NODE) {
    if ((node.textContent ?? '').toLowerCase().includes(needle)) matches = true
  }

  let childMatches = false
  node.childNodes.forEach((child, i) => {
    if (collectExpandPaths(child, [...path, i], query, out)) childMatches = true
  })

  if (childMatches) {
    out.add(pathKey(path))
    matches = true
  }

  return matches
}

function collectDefaultCollapsed(node: Node, path: number[], depth: number, out: Set<string>): void {
  if (node.nodeType !== Node.ELEMENT_NODE) return
  const el = node as Element
  const hasElementChild = Array.from(el.childNodes).some(
    (child) => child.nodeType === Node.ELEMENT_NODE,
  )
  if (depth > 0 && hasElementChild) out.add(pathKey(path))
  el.childNodes.forEach((child, i) => {
    if (child.nodeType === Node.ELEMENT_NODE) {
      collectDefaultCollapsed(child, [...path, i], depth + 1, out)
    }
  })
}

function collectAllBranchPaths(node: Node, path: number[], out: Set<string>): void {
  if (node.nodeType !== Node.ELEMENT_NODE) return
  const el = node as Element
  const hasElementChild = Array.from(el.childNodes).some(
    (child) => child.nodeType === Node.ELEMENT_NODE,
  )
  if (hasElementChild) out.add(pathKey(path))
  el.childNodes.forEach((child, i) => {
    if (child.nodeType === Node.ELEMENT_NODE) collectAllBranchPaths(child, [...path, i], out)
  })
}

type MatchCounter = {
  next: () => number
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

type XmlNodeProps = {
  node: Node
  path: number[]
  depth: number
  query: string
  activeMatchIndex: number
  collapsed: Set<string>
  forceExpanded: Set<string>
  onToggle: (key: string) => void
  counter: MatchCounter
  matchRefs: MutableRefObject<(HTMLElement | null)[]>
}

function visibleChildNodes(node: Element): Node[] {
  return Array.from(node.childNodes).filter(
    (child) =>
      child.nodeType !== Node.TEXT_NODE || (child.textContent?.trim().length ?? 0) > 0,
  )
}

function XmlNode({
  node,
  path,
  depth,
  query,
  activeMatchIndex,
  collapsed,
  forceExpanded,
  onToggle,
  counter,
  matchRefs,
}: XmlNodeProps) {
  if (node.nodeType === Node.TEXT_NODE) {
    const text = node.textContent ?? ''
    if (!text.trim()) return null
    return (
      <span className="report-xml-text">
        {highlightParts(text, query, activeMatchIndex, counter, matchRefs)}
      </span>
    )
  }

  if (node.nodeType === Node.COMMENT_NODE) {
    return (
      <div className="report-tree-node" style={{ paddingLeft: `${depth}rem` }}>
        <span className="report-xml-comment">
          {'<!--'}
          {highlightParts(node.textContent ?? '', query, activeMatchIndex, counter, matchRefs)}
          {'-->'}
        </span>
      </div>
    )
  }

  if (node.nodeType !== Node.ELEMENT_NODE) return null

  const el = node as Element
  const key = pathKey(path)
  const childNodes = visibleChildNodes(el)
  const elementChildren = childNodes.filter((child) => child.nodeType === Node.ELEMENT_NODE)
  const textChildren = childNodes.filter((child) => child.nodeType === Node.TEXT_NODE)
  const hasBranches = elementChildren.length > 0
  const inlineText =
    !hasBranches && textChildren.length === 1 ? (textChildren[0].textContent ?? '') : null
  const isEmpty = childNodes.length === 0
  const expanded = forceExpanded.has(key) || !collapsed.has(key)

  return (
    <div className="report-tree-node">
      <div className="report-tree-row" style={{ paddingLeft: `${depth}rem` }}>
        {hasBranches ? (
          <button
            type="button"
            className="report-tree-toggle"
            onClick={() => onToggle(key)}
            aria-expanded={expanded}
            aria-label={expanded ? 'Collapse element' : 'Expand element'}
          >
            {expanded ? <ChevronDown className="size-3" /> : <ChevronRight className="size-3" />}
          </button>
        ) : (
          <span className="report-tree-toggle-spacer" aria-hidden />
        )}
        <span className="report-xml-tag">
          {'<'}
          {highlightParts(el.tagName, query, activeMatchIndex, counter, matchRefs)}
          {Array.from(el.attributes).map((attr) => (
            <span key={`${attr.name}-${attr.value}`}>
              {' '}
              <span className="report-xml-attr-name">
                {highlightParts(attr.name, query, activeMatchIndex, counter, matchRefs)}
              </span>
              <span className="report-xml-eq">=</span>
              <span className="report-xml-attr-value">
                &quot;
                {highlightParts(attr.value, query, activeMatchIndex, counter, matchRefs)}
                &quot;
              </span>
            </span>
          ))}
          {inlineText != null ? (
            <>
              {'>'}
              <span className="report-xml-text">
                {highlightParts(inlineText, query, activeMatchIndex, counter, matchRefs)}
              </span>
              {'</'}
              {highlightParts(el.tagName, query, activeMatchIndex, counter, matchRefs)}
              {'>'}
            </>
          ) : hasBranches ? (
            expanded ? '>' : ' …>'
          ) : isEmpty ? (
            <>
              {'></'}
              {highlightParts(el.tagName, query, activeMatchIndex, counter, matchRefs)}
              {'>'}
            </>
          ) : (
            ' />'
          )}
        </span>
      </div>
      {hasBranches && expanded ? (
        <>
          {Array.from(el.childNodes).map((child, i) => {
            if (child.nodeType === Node.TEXT_NODE && !child.textContent?.trim()) return null
            return (
              <XmlNode
                key={`${key}-${i}`}
                node={child}
                path={[...path, i]}
                depth={depth + 1}
                query={query}
                activeMatchIndex={activeMatchIndex}
                collapsed={collapsed}
                forceExpanded={forceExpanded}
                onToggle={onToggle}
                counter={counter}
                matchRefs={matchRefs}
              />
            )
          })}
          <div className="report-tree-row" style={{ paddingLeft: `${depth}rem` }}>
            <span className="report-tree-toggle-spacer" aria-hidden />
            <span className="report-xml-tag">
              {'</'}
              {highlightParts(el.tagName, query, activeMatchIndex, counter, matchRefs)}
              {'>'}
            </span>
          </div>
        </>
      ) : null}
    </div>
  )
}

export function XmlTreeView({
  xml,
  searchQuery = '',
  activeMatchIndex = -1,
  onMatchesChange,
  onViewAsHtml,
}: XmlTreeViewProps) {
  const { doc, error } = useMemo(() => parseXmlDocument(xml), [xml])
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set())
  const matchRefs = useRef<(HTMLElement | null)[]>([])
  const query = searchQuery.trim()

  useEffect(() => {
    if (!doc?.documentElement) return
    const initial = new Set<string>()
    collectDefaultCollapsed(doc.documentElement, [0], 0, initial)
    setCollapsed(initial)
  }, [doc])

  const forceExpanded = useMemo(() => {
    if (!doc?.documentElement || !query) return new Set<string>()
    const paths = new Set<string>()
    collectExpandPaths(doc.documentElement, [0], query, paths)
    return paths
  }, [doc, query])

  const matchCount = useMemo(() => {
    if (!doc?.documentElement || !query) return 0
    return countNodeMatches(doc.documentElement, query)
  }, [doc, query])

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
    if (!doc?.documentElement) return
    const next = new Set<string>()
    collectAllBranchPaths(doc.documentElement, [0], next)
    setCollapsed(next)
  }, [doc])

  let counterIndex = 0
  const counter: MatchCounter = {
    next: () => counterIndex++,
  }
  matchRefs.current = []

  if (error || !doc) {
    const isHtml = looksLikeHtml(xml)
    return (
      <div className="report-tree-fallback">
        {isHtml ? (
          <>
            <p className="report-tree-error font-mono text-[12px] text-muted-foreground">
              This document is HTML, not XML.
            </p>
            {onViewAsHtml ? (
              <button
                type="button"
                className="report-tree-tool"
                onClick={() => onViewAsHtml(xml)}
              >
                View as HTML
              </button>
            ) : null}
          </>
        ) : (
          <p className="report-tree-error font-mono text-[12px] text-destructive">{error}</p>
        )}
        {!isHtml ? <pre className="report-tree-raw">{xml}</pre> : null}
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
        <XmlNode
          node={doc.documentElement}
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
