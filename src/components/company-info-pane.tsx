import { forwardRef, useImperativeHandle, useRef } from 'react'
import { Building2, PanelLeftClose, PanelLeftOpen } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { Company } from '@/lib/types'
import { cn } from '@/lib/utils'
import { PaneHeader } from '@/components/pane-header'

export type CompanyInfoPaneHandle = {
  focusPanel: () => void
}

type CompanyInfoPaneProps = {
  company: Company
  collapsed: boolean
  onToggleCollapse: () => void
}

function formatValue(value: unknown): string {
  if (value == null || value === '') return '—'
  if (typeof value === 'object') return JSON.stringify(value, null, 2)
  return String(value)
}

function companyFields(company: Company): Array<{ label: string; value: unknown }> {
  return [
    { label: 'CIK', value: company.cik },
    { label: 'Name', value: company.name },
    { label: 'Ticker', value: company.ticker },
    { label: 'Tickers', value: company.tickers?.join(', ') ?? company.ticker },
    { label: 'Exchanges', value: company.exchanges?.join(', ') },
    { label: 'Entity type', value: company.entity_type },
    { label: 'SIC', value: company.sic },
    { label: 'SIC description', value: company.sic_description },
    { label: 'Category', value: company.category },
    { label: 'Owner org', value: company.owner_org },
    { label: 'Fiscal year end', value: company.fiscal_year_end },
    { label: 'State of incorporation', value: company.state_of_incorporation },
    { label: 'State description', value: company.state_of_incorporation_description },
    { label: 'EIN', value: company.ein },
    { label: 'LEI', value: company.lei },
    { label: 'Phone', value: company.phone },
    { label: 'Website', value: company.website },
    { label: 'Investor website', value: company.investor_website },
    { label: 'Description', value: company.description },
    { label: 'Insider tx (owner)', value: company.insider_transaction_for_owner_exists },
    { label: 'Insider tx (issuer)', value: company.insider_transaction_for_issuer_exists },
    { label: 'Flags', value: company.flags },
    { label: 'Addresses', value: company.addresses },
    { label: 'Former names', value: company.former_names },
    { label: 'Filings', value: company.filing_count },
    { label: 'Facts', value: company.fact_count.toLocaleString() },
    { label: 'Synced', value: new Date(company.synced_at).toLocaleString() },
  ]
}

export const CompanyInfoPane = forwardRef<CompanyInfoPaneHandle, CompanyInfoPaneProps>(
  function CompanyInfoPane({ company, collapsed, onToggleCollapse }, ref) {
    const sectionRef = useRef<HTMLElement>(null)

    useImperativeHandle(ref, () => ({
      focusPanel: () => sectionRef.current?.focus({ preventScroll: true }),
    }))

    const fields = companyFields(company)

    if (collapsed) {
      return (
        <section
          className="panel-c flex w-8 shrink-0 flex-col border-r border-border/40"
          aria-label="Company info"
          title="Company info"
        >
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            className="mx-auto mt-1.5 text-muted-foreground hover:text-tape"
            onClick={onToggleCollapse}
            aria-label="Expand company panel"
          >
            <PanelLeftOpen className="size-3.5" />
          </Button>
          <span
            className="mt-2 flex flex-1 items-start justify-center text-muted-foreground"
            aria-hidden="true"
          >
            <Building2 className="size-3.5" />
          </span>
        </section>
      )
    }

    return (
      <section
        ref={sectionRef}
        tabIndex={-1}
        className="panel-c flex h-full min-h-0 min-w-0 flex-col outline-none focus-visible:ring-1 focus-visible:ring-tape/30"
        aria-label="Company info"
      >
        <PaneHeader
          title="Company"
          meta={company.ticker ?? company.cik}
          actions={
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              className="text-muted-foreground hover:text-foreground"
              onClick={onToggleCollapse}
              aria-label="Collapse company panel"
            >
              <PanelLeftClose className="size-3.5" />
            </Button>
          }
        />
        <div className="min-h-0 flex-1 overflow-auto px-3 py-2">
          <dl className="space-y-1.5">
            {fields.map(({ label, value }) => {
              const text = formatValue(value)
              const multiline = text.includes('\n')
              const empty = text === '—'
              return (
                <div key={label} className="min-w-0">
                  <dt className="text-[10px] tracking-wider text-muted-foreground uppercase">
                    {label}
                  </dt>
                  <dd
                    className={cn(
                      multiline
                        ? 'mt-0.5 font-mono text-[11px] leading-snug break-all whitespace-pre-wrap'
                        : 'truncate font-mono text-[12px]',
                      empty ? 'text-muted-foreground/45' : 'text-foreground/90',
                    )}
                  >
                    {text}
                  </dd>
                </div>
              )
            })}
          </dl>
        </div>
      </section>
    )
  },
)
