import { Fragment, forwardRef, useImperativeHandle, useMemo, useRef, useState } from 'react'
import {
  ChevronDown,
  ChevronRight,
  FilterX,
  Info,
  PanelRightClose,
  PanelRightOpen,
  SearchX,
  TreeDeciduous,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { LegacyFactsChart, XbrlFactsChart } from '@/components/xbrl-facts-chart'
import { PaneEmptyState } from '@/components/pane-empty-state'
import { PaneLoading } from '@/components/pane-loading'
import { cn } from '@/lib/utils'
import { formatValue, mockFacts } from '@/lib/mock-data'
import type { LinkedConcept } from '@/lib/xbrl-locate'
import type {
  Concept,
  Fact,
  XbrlContext,
  XbrlFact,
  XbrlFilingResponse,
  XbrlUnit,
} from '@/lib/types'

export type XbrlTreePaneHandle = {
  focusFilter: () => void
  focusPanel: () => void
}

type XbrlTreePaneProps = {
  xbrlData: XbrlFilingResponse | null
  xbrlLoading?: boolean
  conceptQuery: string
  onConceptQueryChange: (value: string) => void
  onSearchConcepts: () => void
  activeAccession: string | null
  filingForm?: string | null
  usingMock: boolean
  loadFacts: (concept: Concept) => Promise<Fact[]>
  linkedConcept?: LinkedConcept | null
  onLinkConcept?: (taxonomy: string, concept: string) => void
  collapsed: boolean
  onToggleCollapse: () => void
  embedded?: boolean
}

function localName(qname: string): string {
  const i = qname.lastIndexOf(':')
  return i === -1 ? qname : qname.slice(i + 1)
}

function formatPeriod(ctx: XbrlContext): string {
  if (ctx.period.kind === 'instant') return ctx.period.instant
  const { start, end } = ctx.period
  return start === end ? end : `${start} → ${end}`
}

function formatFactValue(fact: XbrlFact): string {
  if (fact.numericValue != null) return formatValue(fact.numericValue)
  return fact.value || '—'
}

function factRawXml(fact: XbrlFact): string {
  const attrs = [
    `contextRef="${fact.contextRef}"`,
    fact.id ? `id="${fact.id}"` : null,
    fact.unitRef ? `unitRef="${fact.unitRef}"` : null,
    fact.decimals != null ? `decimals="${fact.decimals}"` : null,
  ]
    .filter(Boolean)
    .join(' ')
  return `<${fact.taxonomy}:${fact.concept} ${attrs}>${fact.value}</${fact.taxonomy}:${fact.concept}>`
}

function unitLabel(unitRef: string | undefined, units: XbrlUnit[]): string {
  if (!unitRef) return '—'
  return units.find((u) => u.id === unitRef)?.measure ?? unitRef
}

function dimensionBadges(ctx: XbrlContext | undefined): string[] {
  if (!ctx?.segment.length) return []
  return ctx.segment.map((s) =>
    s.kind === 'typed'
      ? `${localName(s.axis)}: ${s.typedValue ?? ''}`
      : `${localName(s.axis)}: ${localName(s.member)}`,
  )
}

export const XbrlTreePane = forwardRef<XbrlTreePaneHandle, XbrlTreePaneProps>(
  function XbrlTreePane(
    {
      xbrlData,
      xbrlLoading = false,
      conceptQuery,
      onConceptQueryChange,
      onSearchConcepts,
      activeAccession,
      filingForm,
      usingMock,
      loadFacts,
      linkedConcept,
      onLinkConcept,
      collapsed,
      onToggleCollapse,
      embedded = false,
    },
    ref,
  ) {
    const sectionRef = useRef<HTMLElement>(null)
    const filterRef = useRef<HTMLInputElement>(null)
    const [expandedGroups, setExpandedGroups] = useState<Set<string>>(new Set())
    const [expandedConcepts, setExpandedConcepts] = useState<Set<string>>(new Set())
    const [expandedFactKeys, setExpandedFactKeys] = useState<Set<string>>(new Set())
    const [rawFactKeys, setRawFactKeys] = useState<Set<string>>(new Set())
    const [fallbackFacts, setFallbackFacts] = useState<Record<string, Fact[]>>({})
    const [loadingConcept, setLoadingConcept] = useState<string | null>(null)

    useImperativeHandle(ref, () => ({
      focusFilter: () => {
        filterRef.current?.focus()
        filterRef.current?.select()
      },
      focusPanel: () => sectionRef.current?.focus({ preventScroll: true }),
    }))

    const contextMap = useMemo(() => {
      const map = new Map<string, XbrlContext>()
      for (const ctx of xbrlData?.contexts ?? []) map.set(ctx.id, ctx)
      return map
    }, [xbrlData?.contexts])

    const factsByConcept = useMemo(() => {
      const map = new Map<string, XbrlFact[]>()
      for (const fact of xbrlData?.facts ?? []) {
        const key = `${fact.taxonomy}:${fact.concept}`
        const list = map.get(key) ?? []
        list.push(fact)
        map.set(key, list)
      }
      return map
    }, [xbrlData?.facts])

    const filteredGroups = useMemo(() => {
      const needle = conceptQuery.trim().toLowerCase()
      const groups = xbrlData?.groups ?? []
      if (!needle) return groups
      return groups
        .map((group) => ({
          ...group,
          concepts: group.concepts.filter(
            (c) =>
              c.concept.toLowerCase().includes(needle) ||
              c.taxonomy.toLowerCase().includes(needle),
          ),
        }))
        .filter((group) => group.concepts.length > 0)
    }, [xbrlData?.groups, conceptQuery])

    const conceptCount = filteredGroups.reduce((n, g) => n + g.concepts.length, 0)
    const useInstance = xbrlData?.source === 'instance'

    async function toggleConcept(taxonomy: string, concept: string) {
      const key = `${taxonomy}:${concept}`
      const next = new Set(expandedConcepts)
      if (next.has(key)) {
        next.delete(key)
        setExpandedConcepts(next)
        return
      }
      next.add(key)
      setExpandedConcepts(next)

      if (useInstance || fallbackFacts[key]) return

      setLoadingConcept(key)
      try {
        const row: Concept = {
          taxonomy,
          concept,
          points: 0,
          first_end: null,
          last_end: null,
        }
        const facts = usingMock ? mockFacts(concept) : await loadFacts(row)
        setFallbackFacts((prev) => ({
          ...prev,
          [key]: facts.filter((f) => (activeAccession ? f.accession === activeAccession : true)),
        }))
      } finally {
        setLoadingConcept(null)
      }
    }

    function toggleFactRow(factKey: string) {
      setExpandedFactKeys((prev) => {
        const next = new Set(prev)
        if (next.has(factKey)) next.delete(factKey)
        else next.add(factKey)
        return next
      })
    }

    function toggleRawFact(factKey: string) {
      setRawFactKeys((prev) => {
        const next = new Set(prev)
        if (next.has(factKey)) next.delete(factKey)
        else next.add(factKey)
        return next
      })
    }

    if (collapsed && !embedded) {
      return (
        <section className="panel-c flex w-8 shrink-0 flex-col">
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            className="mx-auto mt-1.5 text-muted-foreground hover:text-tape"
            onClick={onToggleCollapse}
            aria-label="Expand XBRL panel"
          >
            <PanelRightOpen className="size-3.5" />
          </Button>
          <span
            className="mt-2 font-mono text-[10px] tracking-widest text-muted-foreground uppercase [writing-mode:vertical-rl]"
            style={{ textOrientation: 'mixed' }}
          >
            XBRL
          </span>
        </section>
      )
    }

    return (
      <section
        ref={sectionRef}
        tabIndex={-1}
        className={cn(
          'flex min-h-0 min-w-0 flex-col outline-none focus-visible:ring-1 focus-visible:ring-tape/30',
          embedded ? 'h-full flex-1' : 'panel-c h-full',
        )}
        aria-label="XBRL tree"
      >
        {!embedded ? (
          <div className="pane-strip flex items-center gap-2">
            <span className="text-[11px] font-medium tracking-wider text-muted-foreground uppercase">
              XBRL
            </span>
            <span className="truncate font-mono text-[11px] text-muted-foreground/80">
              {conceptCount} concepts
            </span>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              className="ml-auto shrink-0 text-muted-foreground hover:text-foreground"
              onClick={onToggleCollapse}
              aria-label="Collapse XBRL panel"
            >
              <PanelRightClose className="size-3.5" />
            </Button>
          </div>
        ) : null}

        {xbrlData?.hint ? (
          <div className="flex items-start gap-2 border-b border-border/20 px-3 py-2 text-[11px] text-muted-foreground">
            <Info className="mt-0.5 size-3 shrink-0 text-cold" aria-hidden />
            <span>{xbrlData.hint}</span>
          </div>
        ) : null}

        {xbrlData?.source === 'instance' && xbrlData.instanceFile ? (
          <div className="border-b border-border/20 px-3 py-1.5 font-mono text-[10px] text-muted-foreground/75">
            {xbrlData.instanceFile}
            {' · '}
            {xbrlData.contexts.length} ctx · {xbrlData.facts.length} facts
          </div>
        ) : null}

        <div className={cn('flex h-9 shrink-0 items-center px-3 pb-1', embedded && 'pt-1')}>
          <input
            ref={filterRef}
            className="pane-input"
            value={conceptQuery}
            onChange={(e) => onConceptQueryChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') onSearchConcepts()
            }}
            placeholder="Filter concepts…"
            aria-label="Filter XBRL concepts"
          />
        </div>

        <div className="min-h-0 flex-1 overflow-auto text-[13px]">
          {xbrlLoading ? (
            <PaneLoading label="Loading XBRL…" />
          ) : filteredGroups.length ? (
            filteredGroups.map((group) => (
              <StatementGroup
                key={group.id}
                group={group}
                expanded={expandedGroups.has(group.id)}
                onToggle={() =>
                  setExpandedGroups((prev) => {
                    const next = new Set(prev)
                    if (next.has(group.id)) next.delete(group.id)
                    else next.add(group.id)
                    return next
                  })
                }
                expandedConcepts={expandedConcepts}
                loadingConcept={loadingConcept}
                linkedConcept={linkedConcept}
                useInstance={useInstance}
                factsByConcept={factsByConcept}
                fallbackFacts={fallbackFacts}
                contextMap={contextMap}
                units={xbrlData?.units ?? []}
                expandedFactKeys={expandedFactKeys}
                rawFactKeys={rawFactKeys}
                onToggleConcept={toggleConcept}
                onLinkConcept={onLinkConcept}
                onToggleFactRow={toggleFactRow}
                onToggleRawFact={toggleRawFact}
                activeAccession={activeAccession}
              />
            ))
          ) : conceptQuery.trim() ? (
            <PaneEmptyState
              icon={FilterX}
              title="No matching concepts"
              hint="Clear the filter or try another term."
            />
          ) : (
            <PaneEmptyState
              icon={TreeDeciduous}
              title="No XBRL concepts"
              hint={
                filingForm?.startsWith('4')
                  ? 'Form 4 filings do not include XBRL.'
                  : 'Open a ticker with XBRL data for this filing.'
              }
            />
          )}
        </div>
      </section>
    )
  },
)

function StatementGroup({
  group,
  expanded,
  onToggle,
  expandedConcepts,
  loadingConcept,
  linkedConcept,
  useInstance,
  factsByConcept,
  fallbackFacts,
  contextMap,
  units,
  expandedFactKeys,
  rawFactKeys,
  onToggleConcept,
  onLinkConcept,
  onToggleFactRow,
  onToggleRawFact,
  activeAccession,
}: {
  group: XbrlFilingResponse['groups'][number]
  expanded: boolean
  onToggle: () => void
  expandedConcepts: Set<string>
  loadingConcept: string | null
  linkedConcept?: LinkedConcept | null
  useInstance: boolean
  factsByConcept: Map<string, XbrlFact[]>
  fallbackFacts: Record<string, Fact[]>
  contextMap: Map<string, XbrlContext>
  units: XbrlUnit[]
  expandedFactKeys: Set<string>
  rawFactKeys: Set<string>
  onToggleConcept: (taxonomy: string, concept: string) => void
  onLinkConcept?: (taxonomy: string, concept: string) => void
  onToggleFactRow: (factKey: string) => void
  onToggleRawFact: (factKey: string) => void
  activeAccession: string | null
}) {
  const factTotal = group.concepts.reduce((n, c) => n + c.factCount, 0)

  return (
    <div className="border-b border-border/30 last:border-b-0">
      <button type="button" className="pane-tree-toggle" onClick={onToggle} aria-expanded={expanded}>
        {expanded ? (
          <ChevronDown className="size-3 shrink-0 text-tape" />
        ) : (
          <ChevronRight className="size-3 shrink-0 text-muted-foreground" />
        )}
        <span className="font-mono text-[10px] tracking-wider text-muted-foreground uppercase">
          {group.label}
        </span>
        <span className="ml-auto font-mono text-[11px] text-muted-foreground tabular-nums">
          {group.concepts.length} · {factTotal}
        </span>
      </button>

      {expanded
        ? group.concepts.map((row) => {
            const key = `${row.taxonomy}:${row.concept}`
            const open = expandedConcepts.has(key)
            const instanceFacts = factsByConcept.get(key) ?? []
            const legacyFacts = fallbackFacts[key] ?? []
            const linked =
              linkedConcept?.taxonomy === row.taxonomy &&
              linkedConcept?.concept === row.concept

            return (
              <div key={key}>
                <div
                  className={cn(
                    'flex w-full items-start gap-0.5 rounded-md py-1.5 pr-2 pl-3',
                    open && 'bg-accent/15',
                    linked && 'xbrl-concept-linked',
                  )}
                >
                  <button
                    type="button"
                    className="pane-icon-btn mt-0.5 shrink-0"
                    onClick={() => onToggleConcept(row.taxonomy, row.concept)}
                    aria-label={open ? 'Collapse facts' : 'Expand facts'}
                    aria-expanded={open}
                  >
                    {open ? <ChevronDown className="size-3" /> : <ChevronRight className="size-3" />}
                  </button>
                  <button
                    type="button"
                    className="pane-row-hover min-w-0 flex-1 rounded-md px-1 py-0.5 text-left"
                    onClick={() => onLinkConcept?.(row.taxonomy, row.concept)}
                    aria-label={`Link ${row.concept} to report`}
                    title="Show in report"
                  >
                    <span className="block font-mono text-[12px] leading-snug text-foreground">
                      {row.concept}
                    </span>
                    <span className="font-mono text-[11px] text-cold/90">{row.taxonomy}</span>
                    <span className="ml-2 font-mono text-[11px] text-muted-foreground tabular-nums">
                      {row.factCount} facts
                    </span>
                  </button>
                </div>

                {open ? (
                  <div className="pb-2 pl-8 pr-2">
                    {loadingConcept === key ? (
                      <PaneLoading label="Loading facts…" compact />
                    ) : useInstance ? (
                      instanceFacts.length ? (
                        <>
                          <XbrlFactsChart
                            facts={instanceFacts}
                            contextMap={contextMap}
                            units={units}
                          />
                          <InstanceFactsTable
                            facts={instanceFacts}
                            contextMap={contextMap}
                            units={units}
                            expandedFactKeys={expandedFactKeys}
                            rawFactKeys={rawFactKeys}
                            onToggleFactRow={onToggleFactRow}
                            onToggleRawFact={onToggleRawFact}
                          />
                        </>
                      ) : (
                        <PaneEmptyState icon={SearchX} title="No facts" hint="No values in instance." compact />
                      )
                    ) : legacyFacts.length ? (
                      <>
                        <LegacyFactsChart facts={legacyFacts} />
                        <LegacyFactsTable facts={legacyFacts} />
                      </>
                    ) : (
                      <PaneEmptyState
                        icon={SearchX}
                        title="No facts"
                        hint={
                          activeAccession
                            ? 'No values for this filing.'
                            : 'Select a filing to load facts.'
                        }
                        compact
                      />
                    )}
                  </div>
                ) : null}
              </div>
            )
          })
        : null}
    </div>
  )
}

function InstanceFactsTable({
  facts,
  contextMap,
  units,
  expandedFactKeys,
  rawFactKeys,
  onToggleFactRow,
  onToggleRawFact,
}: {
  facts: XbrlFact[]
  contextMap: Map<string, XbrlContext>
  units: XbrlUnit[]
  expandedFactKeys: Set<string>
  rawFactKeys: Set<string>
  onToggleFactRow: (factKey: string) => void
  onToggleRawFact: (factKey: string) => void
}) {
  return (
    <div className="overflow-x-auto rounded-lg bg-[var(--panel-b)]">
      <table className="w-full min-w-[520px] border-collapse font-mono text-[10px]">
        <thead>
          <tr className="text-left text-muted-foreground">
            <th className="w-5 px-1 py-1 font-normal" aria-hidden />
            <th className="px-2 py-1 font-normal">Value</th>
            <th className="px-2 py-1 font-normal">Period</th>
            <th className="px-2 py-1 font-normal">Dimensions</th>
            <th className="px-2 py-1 font-normal">Unit</th>
            <th className="px-2 py-1 font-normal">Dec</th>
            <th className="px-2 py-1 font-normal">Context</th>
          </tr>
        </thead>
        <tbody>
          {facts.map((fact, i) => {
            const ctx = contextMap.get(fact.contextRef)
            const badges = dimensionBadges(ctx)
            const factKey = `${fact.contextRef}:${i}`
            const expanded = expandedFactKeys.has(factKey)
            const showRaw = rawFactKeys.has(factKey)

            return (
              <Fragment key={factKey}>
                <tr
                  className={cn(
                    'border-t border-border/15 align-top cursor-pointer transition-colors',
                    expanded ? 'bg-accent/15' : 'hover:bg-accent/8',
                  )}
                  onClick={() => onToggleFactRow(factKey)}
                  aria-expanded={expanded}
                >
                  <td className="px-1 py-1 text-muted-foreground">
                    {expanded ? (
                      <ChevronDown className="size-3 shrink-0 text-tape" aria-hidden />
                    ) : (
                      <ChevronRight className="size-3 shrink-0" aria-hidden />
                    )}
                  </td>
                  <td className="max-w-[120px] truncate px-2 py-1 tabular-nums text-foreground">
                    {formatFactValue(fact)}
                  </td>
                  <td className="whitespace-nowrap px-2 py-1 text-muted-foreground">
                    {ctx ? formatPeriod(ctx) : '—'}
                  </td>
                  <td className="px-2 py-1">
                    {badges.length ? (
                      <div className="flex flex-wrap gap-1">
                        {badges.map((badge) => (
                          <span
                            key={badge}
                            className="rounded bg-cold/10 px-1 py-0.5 text-[9px] text-cold"
                          >
                            {badge}
                          </span>
                        ))}
                      </div>
                    ) : (
                      <span className="text-muted-foreground/60">—</span>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-2 py-1 text-muted-foreground">
                    {unitLabel(fact.unitRef, units)}
                  </td>
                  <td className="px-2 py-1 tabular-nums text-muted-foreground">
                    {fact.decimals ?? '—'}
                  </td>
                  <td className="px-2 py-1 text-cold">{fact.contextRef}</td>
                </tr>
                {expanded ? (
                  <tr className="border-t border-border/10 bg-background/30">
                    <td colSpan={7} className="px-2 py-2">
                      {ctx ? <ContextInspector ctx={ctx} /> : null}
                      <button
                        type="button"
                        className="mt-1.5 text-[9px] text-muted-foreground/70 hover:text-foreground"
                        onClick={(e) => {
                          e.stopPropagation()
                          onToggleRawFact(factKey)
                        }}
                      >
                        {showRaw ? 'hide xml' : 'raw'}
                      </button>
                      {showRaw ? (
                        <pre className="mt-1 overflow-x-auto whitespace-pre-wrap break-all text-[9px] text-muted-foreground">
                          {factRawXml(fact)}
                        </pre>
                      ) : null}
                    </td>
                  </tr>
                ) : null}
              </Fragment>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

function ContextInspector({ ctx }: { ctx: XbrlContext }) {
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 font-mono text-[10px]">
      <dt className="text-muted-foreground">Entity</dt>
      <dd className="text-foreground">
        {ctx.entity.identifier}
        <span className="ml-2 text-muted-foreground/70">{localName(ctx.entity.scheme)}</span>
      </dd>
      <dt className="text-muted-foreground">Period</dt>
      <dd className="text-foreground">{formatPeriod(ctx)}</dd>
      {ctx.segment.length ? (
        <>
          <dt className="text-muted-foreground">Dimensions</dt>
          <dd className="space-y-0.5">
            {ctx.segment.map((s) => (
              <div key={`${s.axis}:${s.member}:${s.typedValue ?? ''}`}>
                <span className="text-cold">{localName(s.axis)}</span>
                <span className="text-muted-foreground"> → </span>
                <span className="text-foreground">
                  {s.kind === 'typed' ? s.typedValue : localName(s.member)}
                </span>
              </div>
            ))}
          </dd>
        </>
      ) : null}
    </dl>
  )
}

function LegacyFactsTable({ facts }: { facts: Fact[] }) {
  return (
    <ul className="space-y-0.5 rounded-lg bg-[var(--panel-b)] py-1">
      {facts.slice(0, 12).map((f, i) => (
        <li
          key={`${f.end_date}-${i}`}
          className="flex items-baseline justify-between gap-2 px-2 py-0.5 font-mono text-[11px] leading-tight"
        >
          <span className="text-muted-foreground">{f.end_date ?? '—'}</span>
          <span className="truncate text-right tabular-nums text-foreground">
            {formatValue(f.value)}
          </span>
          <span className="shrink-0 text-muted-foreground/80">{f.unit}</span>
        </li>
      ))}
    </ul>
  )
}
