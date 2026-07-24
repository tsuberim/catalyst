import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from 'react'
import { createPortal } from 'react-dom'
import { FilterX, FolderOpen } from 'lucide-react'
import { cn } from '@/lib/utils'
import {
  ColumnFilter,
  ColumnFilterSelect,
  ColumnFilterTrigger,
} from '@/components/column-filter'
import {
  DEFAULT_FORM_FILTERS,
  FORM_FILTER_STORAGE_KEY,
  filingYears,
  filterFilingsByDate,
  filterFilingsByForm,
  filingBaseForm,
  sortFilingsNewestFirst,
} from '@/lib/mock-data'
import type { Filing } from '@/lib/types'
import { PaneEmptyState } from '@/components/pane-empty-state'
import { PaneLoading } from '@/components/pane-loading'
import { PaneHeader } from '@/components/pane-header'

export type FilingsPaneHandle = {
  focusPanel: () => void
  getVisibleAccessions: () => string[]
}

type FilingsPaneProps = {
  filings: Filing[]
  activeAccession: string | null
  onSelect: (accession: string) => void
  selectedForms: Set<string>
  onSelectedFormsChange: (forms: Set<string>) => void
  filedYear: string
  onFiledYearChange: (year: string) => void
  reportYear: string
  onReportYearChange: (year: string) => void
  loading?: boolean
  embedded?: boolean
}

export const FilingsPane = forwardRef<FilingsPaneHandle, FilingsPaneProps>(
  function FilingsPane(
    { filings, activeAccession, onSelect, selectedForms, onSelectedFormsChange, filedYear, onFiledYearChange, reportYear, onReportYearChange, loading = false, embedded = false },
    ref,
  ) {
    const [formFilterOpen, setFormFilterOpen] = useState(false)
    const [formSearch, setFormSearch] = useState('')
    const [dropdownStyle, setDropdownStyle] = useState<CSSProperties>({})
    const sectionRef = useRef<HTMLElement>(null)
    const formTriggerRef = useRef<HTMLButtonElement>(null)
    const formDropdownRef = useRef<HTMLDivElement>(null)
    const formSearchRef = useRef<HTMLInputElement>(null)
    const rowRefs = useRef<Map<string, HTMLTableRowElement>>(new Map())

    const formOptions = useMemo(() => {
      const seen = new Set<string>(DEFAULT_FORM_FILTERS)
      const extras: string[] = []
      for (const f of filings) {
        const base = filingBaseForm(f.form)
        if (!seen.has(base)) {
          seen.add(base)
          extras.push(base)
        }
      }
      extras.sort((a, b) => a.localeCompare(b))
      return [...DEFAULT_FORM_FILTERS, ...extras]
    }, [filings])

    const filteredFormOptions = useMemo(() => {
      const q = formSearch.trim().toLowerCase()
      if (!q) return formOptions
      return formOptions.filter((form) => form.toLowerCase().includes(q))
    }, [formOptions, formSearch])

    const filedYears = useMemo(() => filingYears(filings, 'filing_date'), [filings])
    const reportYears = useMemo(() => filingYears(filings, 'report_date'), [filings])

    const visible = useMemo(() => {
      const sorted = sortFilingsNewestFirst(filings)
      const byForm = filterFilingsByForm(sorted, selectedForms)
      return filterFilingsByDate(byForm, filedYear, reportYear)
    }, [filings, filedYear, reportYear, selectedForms])

    const dateFilterActive = filedYear !== '' || reportYear !== ''
    const formFilterActive = selectedForms.size < formOptions.length
    const formFilterLabel = formFilterActive ? String(selectedForms.size) : 'All'

    useEffect(() => {
      localStorage.setItem(FORM_FILTER_STORAGE_KEY, JSON.stringify([...selectedForms]))
    }, [selectedForms])

    useEffect(() => {
      if (!formFilterOpen) {
        setFormSearch('')
        return
      }

      function updatePosition() {
        const rect = formTriggerRef.current?.getBoundingClientRect()
        if (!rect) return
        setDropdownStyle({
          position: 'fixed',
          top: rect.bottom + 4,
          left: rect.left,
          zIndex: 50,
        })
      }

      updatePosition()
      requestAnimationFrame(() => formSearchRef.current?.focus())

      function onPointerDown(e: MouseEvent) {
        const target = e.target as Node
        if (formTriggerRef.current?.contains(target)) return
        if (formDropdownRef.current?.contains(target)) return
        setFormFilterOpen(false)
      }
      function onKeyDown(e: KeyboardEvent) {
        if (e.key === 'Escape') setFormFilterOpen(false)
      }

      window.addEventListener('resize', updatePosition)
      window.addEventListener('scroll', updatePosition, true)
      document.addEventListener('mousedown', onPointerDown)
      document.addEventListener('keydown', onKeyDown)
      return () => {
        window.removeEventListener('resize', updatePosition)
        window.removeEventListener('scroll', updatePosition, true)
        document.removeEventListener('mousedown', onPointerDown)
        document.removeEventListener('keydown', onKeyDown)
      }
    }, [formFilterOpen])

    function toggleForm(form: string) {
      const next = new Set(selectedForms)
      if (next.has(form)) next.delete(form)
      else next.add(form)
      onSelectedFormsChange(next)
    }

    useImperativeHandle(ref, () => ({
      focusPanel: () => sectionRef.current?.focus({ preventScroll: true }),
      getVisibleAccessions: () => visible.map((f) => f.accession),
    }))

    useEffect(() => {
      if (!activeAccession) return
      rowRefs.current.get(activeAccession)?.scrollIntoView({ block: 'nearest' })
    }, [activeAccession])

    const headerMeta =
      selectedForms.size > 0 && visible.length
        ? `${visible.length} · ${selectedForms.size} forms`
        : selectedForms.size > 0
          ? `${selectedForms.size} forms`
          : undefined

    const emptyState = !selectedForms.size
      ? {
          icon: FilterX,
          title: 'No form types selected',
          hint: 'Enable at least one form type to show filings.',
        }
      : filings.length
        ? {
            icon: FilterX,
            title: 'No matching filings',
            hint: dateFilterActive
              ? 'Adjust the date or form filters.'
              : 'Adjust the form selection.',
          }
        : {
            icon: FolderOpen,
            title: 'No filings loaded',
            hint: 'Search a ticker to load its filing history.',
          }

    return (
      <section
        ref={sectionRef}
        tabIndex={-1}
        className={cn(
          'flex h-full min-h-0 min-w-0 flex-col outline-none focus-visible:ring-1 focus-visible:ring-tape/30',
          !embedded && 'panel-a',
        )}
        aria-label="Filings panel"
      >
        {!embedded ? <PaneHeader title="Filings" meta={headerMeta} /> : null}
        <div className="min-h-0 flex-1 overflow-auto">
          {loading && !visible.length ? (
            <PaneLoading label="Loading filings…" />
          ) : (
            <>
              <table className="w-full text-left text-[13px]">
            <thead className="sticky top-0 z-10 border-b border-border/25 bg-[var(--panel-a)] text-muted-foreground">
              <tr>
                <ColumnFilter label="Filed" first>
                  <ColumnFilterSelect
                    value={filedYear}
                    onChange={(e) => onFiledYearChange(e.target.value)}
                    aria-label="Filter by filed year"
                    active={filedYear !== ''}
                  >
                    <option value="">All</option>
                    {filedYears.map((y) => (
                      <option key={y} value={y}>
                        {y}
                      </option>
                    ))}
                  </ColumnFilterSelect>
                </ColumnFilter>
                <ColumnFilter label="Report">
                  <ColumnFilterSelect
                    value={reportYear}
                    onChange={(e) => onReportYearChange(e.target.value)}
                    aria-label="Filter by report year"
                    active={reportYear !== ''}
                  >
                    <option value="">All</option>
                    {reportYears.map((y) => (
                      <option key={y} value={y}>
                        {y}
                      </option>
                    ))}
                  </ColumnFilterSelect>
                </ColumnFilter>
                <ColumnFilter label="Form">
                  <ColumnFilterTrigger
                    ref={formTriggerRef}
                    label={formFilterLabel}
                    active={formFilterActive}
                    open={formFilterOpen}
                    aria-expanded={formFilterOpen}
                    aria-haspopup={true}
                    aria-label="Filter by form type"
                    onClick={() => setFormFilterOpen((open) => !open)}
                  />
                  {formFilterOpen
                    ? createPortal(
                        <div
                          ref={formDropdownRef}
                          style={dropdownStyle}
                          className="min-w-[200px] max-w-[min(280px,calc(100vw-16px))] rounded-lg border border-border/50 bg-popover shadow-popover"
                          role="listbox"
                          aria-label="Form types"
                          aria-multiselectable
                        >
                          <div className="border-b border-border/50 p-2">
                            <input
                              ref={formSearchRef}
                              type="search"
                              value={formSearch}
                              onChange={(e) => setFormSearch(e.target.value)}
                              placeholder="Search forms…"
                              aria-label="Search form types"
                              className="pane-input w-full text-[12px]"
                              onKeyDown={(e) => {
                                if (e.key === 'Escape') {
                                  e.stopPropagation()
                                  setFormFilterOpen(false)
                                }
                              }}
                            />
                          </div>
                          <div className="max-h-56 overflow-auto p-1">
                            {filteredFormOptions.length ? (
                              filteredFormOptions.map((form) => {
                                const active = selectedForms.has(form)
                                return (
                                  <label
                                    key={form}
                                    role="option"
                                    aria-selected={active}
                                    className="pane-row-hover flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5"
                                  >
                                    <input
                                      type="checkbox"
                                      checked={active}
                                      onChange={() => toggleForm(form)}
                                      className="size-3.5 shrink-0 accent-tape"
                                    />
                                    <span className="font-mono text-[12px] tracking-wide">
                                      {form}
                                    </span>
                                  </label>
                                )
                              })
                            ) : (
                              <PaneEmptyState
                                icon={FilterX}
                                title="No matching forms"
                                compact
                                className="py-4"
                              />
                            )}
                          </div>
                        </div>,
                        document.body,
                      )
                    : null}
                </ColumnFilter>
              </tr>
            </thead>
            <tbody>
              {visible.map((f) => {
                const active = activeAccession === f.accession
                return (
                  <tr
                    key={f.accession}
                    ref={(el) => {
                      if (el) rowRefs.current.set(f.accession, el)
                      else rowRefs.current.delete(f.accession)
                    }}
                    className={cn(
                      'pane-row-hover cursor-pointer',
                      active && 'filing-row-active',
                    )}
                    onClick={() => onSelect(f.accession)}
                  >
                    <td className="px-3 py-1.5 font-mono text-[13px] font-medium whitespace-nowrap text-tape">
                      {f.filing_date}
                    </td>
                    <td className="px-2 py-1.5 font-mono text-[12px] whitespace-nowrap text-foreground/80">
                      {f.report_date ?? '—'}
                    </td>
                    <td className="px-2 py-1.5">
                      <span
                        className={cn(
                          'font-mono text-[12px]',
                          f.form.startsWith('10') ? 'text-cold' : 'text-muted-foreground',
                        )}
                      >
                        {f.form}
                      </span>
                    </td>
                  </tr>
                )
              })}
            </tbody>
              </table>
              {!visible.length && !loading ? (
                <PaneEmptyState
                  icon={emptyState.icon}
                  title={emptyState.title}
                  hint={emptyState.hint}
                />
              ) : null}
            </>
          )}
        </div>
      </section>
    )
  },
)
