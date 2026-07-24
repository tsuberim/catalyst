import { useMemo, useState, type ReactNode } from 'react'
import { ChevronDown, ChevronRight } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { MacroSummary } from '@/lib/types'
import { PaneEmptyState } from '@/components/pane-empty-state'
import { PaneLoading } from '@/components/pane-loading'

type MacroPaneProps = {
  summary: MacroSummary | null
  loading?: boolean
  error?: string | null
  usingMock?: boolean
}

function pctRate(value: number, digits = 2): string {
  return `${value.toFixed(digits)}%`
}

function pctSpread(value: number): string {
  return `${(value * 100).toFixed(2)}%`
}

function formatRowMeta(filtered: number, total: number, label: string, suffix?: string): string {
  const count =
    filtered === total ? `${total} ${label}` : `${filtered} / ${total} ${label}`
  return suffix ? `${count} · ${suffix}` : count
}

export function MacroPane({ summary, loading = false, error, usingMock = false }: MacroPaneProps) {
  const [countryQuery, setCountryQuery] = useState('')
  const [betaQuery, setBetaQuery] = useState('')
  const [reitQuery, setReitQuery] = useState('')

  const countryRows = useMemo(() => {
    if (!summary) return []
    const q = countryQuery.trim().toLowerCase()
    if (!q) return summary.countryRisk.rows
    return summary.countryRisk.rows.filter(
      (row) =>
        row.country.toLowerCase().includes(q) ||
        row.region.toLowerCase().includes(q) ||
        row.rating.toLowerCase().includes(q),
    )
  }, [summary, countryQuery])

  const betaRows = useMemo(() => {
    if (!summary) return []
    const q = betaQuery.trim().toLowerCase()
    if (!q) return summary.industryBetas.rows
    return summary.industryBetas.rows.filter((row) => row.industry.toLowerCase().includes(q))
  }, [summary, betaQuery])

  const reitRows = useMemo(() => {
    if (!summary) return []
    const q = reitQuery.trim().toLowerCase()
    if (!q) return summary.reitCapRates.rows
    return summary.reitCapRates.rows.filter((row) => row.propertyType.toLowerCase().includes(q))
  }, [summary, reitQuery])

  if (loading && !summary) {
    return <PaneLoading label="Loading macro data…" />
  }

  if (!summary) {
    return (
      <PaneEmptyState
        title={error ?? 'No macro data'}
        hint={
          error
            ? 'Damodaran site may be unavailable. Mock mode uses sample reference data.'
            : 'Run npm run macro -- sync or restart the API.'
        }
        compact
      />
    )
  }

  const { erp } = summary
  const erpSummary = `${erp.asOfDate} · ${pctRate(erp.impliedErp.trailingAdjPayout)} ERP · ${pctRate(erp.riskFreeRate)} RF`

  return (
    <section
      className="flex h-full min-h-0 min-w-0 flex-col overflow-hidden outline-none"
      aria-label="Macro reference data"
    >
      <div className="min-h-0 flex-1 overflow-auto">
        <CollapsibleBlock title="Implied ERP" summary={erpSummary}>
          <div className="border-b border-border/20 px-3 pb-3">
            <div className="grid grid-cols-2 gap-2">
              <HeadlineStat label="ERP (adj payout)" value={pctRate(erp.impliedErp.trailingAdjPayout)} />
              <HeadlineStat label="Risk-free (US T-bond)" value={pctRate(erp.riskFreeRate)} />
            </div>
            <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 font-mono text-[10px] text-muted-foreground">
              <div className="flex justify-between gap-2">
                <dt>Cash yield ERP</dt>
                <dd className="tabular-nums text-foreground/85">{pctRate(erp.impliedErp.trailingCashYield)}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt>10y CF yield ERP</dt>
                <dd className="tabular-nums text-foreground/85">{pctRate(erp.impliedErp.avgCfYield10y)}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt>Adj risk-free</dt>
                <dd className="tabular-nums text-foreground/85">{pctRate(erp.adjustedRiskFreeRate)}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt>US default spread</dt>
                <dd className="tabular-nums text-foreground/85">{pctRate(erp.defaultSpread)}</dd>
              </div>
            </dl>
            <p className="mt-2 font-mono text-[10px] text-muted-foreground/75">
              {usingMock ? 'mock' : summary.cached ? 'cached' : 'live'}
              {' · '}
              {new Date(erp.fetchedAt).toLocaleString()}
            </p>
          </div>
        </CollapsibleBlock>

        <MacroSection
          title="Country risk"
          meta={formatRowMeta(
            countryRows.length,
            summary.countryRisk.rows.length,
            'countries',
            summary.countryRisk.asOfDate,
          )}
          query={countryQuery}
          onQueryChange={setCountryQuery}
          placeholder="Filter country, region, rating…"
        >
          <table className="w-full min-w-[420px] border-collapse font-mono text-[10px]">
            <thead className="sticky top-0 z-10 bg-background/95 text-muted-foreground">
              <tr className="border-b border-border/30">
                <th className="px-2 py-1 text-left font-normal">Country</th>
                <th className="px-2 py-1 text-left font-normal">Region</th>
                <th className="px-2 py-1 text-right font-normal">CRP</th>
                <th className="px-2 py-1 text-right font-normal">ERP</th>
                <th className="px-2 py-1 text-right font-normal">Rating</th>
              </tr>
            </thead>
            <tbody>
              {countryRows.map((row) => (
                <tr key={row.country} className="border-b border-border/15 hover:bg-muted/20">
                  <td className="max-w-[120px] truncate px-2 py-1 text-foreground/90">{row.country}</td>
                  <td className="max-w-[100px] truncate px-2 py-1 text-muted-foreground">{row.region}</td>
                  <td className="px-2 py-1 text-right tabular-nums">{pctSpread(row.countryRiskPremium)}</td>
                  <td className="px-2 py-1 text-right tabular-nums">{pctSpread(row.totalEquityRiskPremium)}</td>
                  <td className="px-2 py-1 text-right tabular-nums text-muted-foreground">{row.rating}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </MacroSection>

        <MacroSection
          title="Industry betas"
          meta={formatRowMeta(betaRows.length, summary.industryBetas.rows.length, 'industries')}
          query={betaQuery}
          onQueryChange={setBetaQuery}
          placeholder="Filter industry…"
        >
          <table className="w-full min-w-[420px] border-collapse font-mono text-[10px]">
            <thead className="sticky top-0 z-10 bg-background/95 text-muted-foreground">
              <tr className="border-b border-border/30">
                <th className="px-2 py-1 text-left font-normal">Industry</th>
                <th className="px-2 py-1 text-right font-normal">n</th>
                <th className="px-2 py-1 text-right font-normal">Unlev β</th>
                <th className="px-2 py-1 text-right font-normal">D/E</th>
              </tr>
            </thead>
            <tbody>
              {betaRows.map((row) => (
                <tr key={row.industry} className="border-b border-border/15 hover:bg-muted/20">
                  <td className="max-w-[180px] truncate px-2 py-1 text-foreground/90">{row.industry}</td>
                  <td className="px-2 py-1 text-right tabular-nums text-muted-foreground">{row.numFirms}</td>
                  <td className="px-2 py-1 text-right tabular-nums">{row.unleveredBeta.toFixed(2)}</td>
                  <td className="px-2 py-1 text-right tabular-nums text-muted-foreground">
                    {row.deRatio.toFixed(2)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </MacroSection>

        <MacroSection
          title="REIT cap rates"
          meta={formatRowMeta(
            reitRows.length,
            summary.reitCapRates.rows.length,
            'sectors',
            summary.reitCapRates.asOfDate,
          )}
          query={reitQuery}
          onQueryChange={setReitQuery}
          placeholder="Filter property type…"
        >
          <table className="w-full min-w-[420px] border-collapse font-mono text-[10px]">
            <thead className="sticky top-0 z-10 bg-background/95 text-muted-foreground">
              <tr className="border-b border-border/30">
                <th className="px-2 py-1 text-left font-normal">Property type</th>
                <th className="px-2 py-1 text-right font-normal">n</th>
                <th className="px-2 py-1 text-right font-normal">Cap rate</th>
                <th className="px-2 py-1 text-right font-normal">ROE</th>
                <th className="px-2 py-1 text-right font-normal">WACC</th>
              </tr>
            </thead>
            <tbody>
              {reitRows.map((row) => (
                <tr key={row.propertyType} className="border-b border-border/15 hover:bg-muted/20">
                  <td className="max-w-[160px] truncate px-2 py-1 text-foreground/90">{row.propertyType}</td>
                  <td className="px-2 py-1 text-right tabular-nums text-muted-foreground">{row.numFirms}</td>
                  <td className="px-2 py-1 text-right tabular-nums">{pctRate(row.capRate)}</td>
                  <td className="px-2 py-1 text-right tabular-nums text-muted-foreground">
                    {row.roe != null ? pctRate(row.roe) : '—'}
                  </td>
                  <td className="px-2 py-1 text-right tabular-nums text-muted-foreground">
                    {row.costOfCapital != null ? pctRate(row.costOfCapital) : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </MacroSection>
      </div>
    </section>
  )
}

function HeadlineStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded border border-border/25 bg-background/40 px-2 py-1.5">
      <p className="font-mono text-[10px] tracking-wide text-muted-foreground uppercase">{label}</p>
      <p className="mt-0.5 font-mono text-[18px] leading-none tabular-nums text-foreground">{value}</p>
    </div>
  )
}

function CollapsibleSectionHeader({
  title,
  summary,
  expanded,
  onToggle,
}: {
  title: string
  summary: string
  expanded: boolean
  onToggle: () => void
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      className={cn(
        'flex w-full min-w-0 items-center gap-1.5 px-3 py-2 text-left',
        'hover:bg-muted/15 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-tape/30',
      )}
      aria-expanded={expanded}
    >
      <span className="shrink-0 text-muted-foreground" aria-hidden>
        {expanded ? <ChevronDown className="size-3" /> : <ChevronRight className="size-3" />}
      </span>
      <span className="shrink-0 font-mono text-[10px] tracking-wider text-muted-foreground uppercase">
        {title}
      </span>
      <span className="min-w-0 truncate font-mono text-[10px] text-muted-foreground/70">· {summary}</span>
    </button>
  )
}

function CollapsibleBlock({
  title,
  summary,
  children,
}: {
  title: string
  summary: string
  children: ReactNode
}) {
  const [expanded, setExpanded] = useState(false)

  return (
    <div className="border-b border-border/30 last:border-b-0">
      <CollapsibleSectionHeader
        title={title}
        summary={summary}
        expanded={expanded}
        onToggle={() => setExpanded((value) => !value)}
      />
      {expanded ? children : null}
    </div>
  )
}

function MacroSection({
  title,
  meta,
  query,
  onQueryChange,
  placeholder,
  children,
}: {
  title: string
  meta: string
  query: string
  onQueryChange: (value: string) => void
  placeholder: string
  children: ReactNode
}) {
  const [expanded, setExpanded] = useState(false)

  return (
    <div className="border-b border-border/30 last:border-b-0">
      <CollapsibleSectionHeader
        title={title}
        summary={meta}
        expanded={expanded}
        onToggle={() => setExpanded((value) => !value)}
      />
      {expanded ? (
        <>
          <div className="px-3 py-2">
            <input
              type="search"
              value={query}
              onChange={(e) => onQueryChange(e.target.value)}
              placeholder={placeholder}
              className={cn(
                'w-full rounded border border-border/30 bg-background/50 px-2 py-1',
                'font-mono text-[11px] text-foreground placeholder:text-muted-foreground/60',
                'outline-none focus:border-border/60',
              )}
            />
          </div>
          <div className="overflow-x-auto px-1 pb-3">{children}</div>
        </>
      ) : null}
    </div>
  )
}
