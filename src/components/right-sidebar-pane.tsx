import { forwardRef, useImperativeHandle, useRef, type ReactNode } from 'react'
import { PanelRightClose, PanelRightOpen } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import type { Concept, Fact, Filing, XbrlFilingResponse } from '@/lib/types'
import { ModelEditorPane, type ModelEditorPaneHandle } from '@/components/model-editor-pane'
import { SubmissionFilesPane } from '@/components/submission-files-pane'
import { XbrlTreePane, type XbrlTreePaneHandle } from '@/components/xbrl-tree-pane'
import type { SidebarTab } from '@/lib/url-state'

export type RightSidebarPaneHandle = XbrlTreePaneHandle

type RightSidebarPaneProps = {
  filing: Filing | null
  activeFile: string | null
  onSelectFile: (filename: string) => void
  tab: SidebarTab
  onTabChange: (tab: SidebarTab) => void
  xbrlData: XbrlFilingResponse | null
  conceptQuery: string
  onConceptQueryChange: (value: string) => void
  fileQuery: string
  onFileQueryChange: (value: string) => void
  onSearchConcepts: () => void
  activeAccession: string | null
  usingMock: boolean
  ticker?: string | null
  xbrlLoading?: boolean
  loadFacts: (concept: Concept) => Promise<Fact[]>
  linkedConcept?: { taxonomy: string; concept: string } | null
  onLinkConcept?: (taxonomy: string, concept: string) => void
  collapsed: boolean
  onToggleCollapse: () => void
  modelFullscreen?: boolean
  onModelFullscreenChange?: (fullscreen: boolean) => void
  tabsDisabled?: boolean
}

const COLLAPSED_LABEL: Record<SidebarTab, string> = {
  files: 'Files',
  xbrl: 'XBRL',
  model: 'Model',
}

export const RightSidebarPane = forwardRef<RightSidebarPaneHandle, RightSidebarPaneProps>(
  function RightSidebarPane(
    {
      filing,
      activeFile,
      onSelectFile,
      tab,
      onTabChange,
      xbrlData,
      conceptQuery,
      onConceptQueryChange,
      fileQuery,
      onFileQueryChange,
      onSearchConcepts,
      activeAccession,
      usingMock,
      ticker,
      xbrlLoading = false,
      loadFacts,
      linkedConcept,
      onLinkConcept,
      collapsed,
      onToggleCollapse,
      modelFullscreen,
      onModelFullscreenChange,
      tabsDisabled = false,
    },
    ref,
  ) {
    const sectionRef = useRef<HTMLElement>(null)
    const xbrlRef = useRef<XbrlTreePaneHandle>(null)
    const modelRef = useRef<ModelEditorPaneHandle>(null)

    useImperativeHandle(ref, () => ({
      focusFilter: () => {
        if (tab === 'xbrl') xbrlRef.current?.focusFilter()
      },
      focusPanel: () => {
        if (tab === 'xbrl') xbrlRef.current?.focusPanel()
        else if (tab === 'model') modelRef.current?.focusPanel()
        else sectionRef.current?.focus({ preventScroll: true })
      },
    }))

    if (collapsed) {
      const collapsedLabel = COLLAPSED_LABEL[tab]
      return (
        <section
          data-pane="right-sidebar"
          className="panel-c flex w-8 shrink-0 flex-col border-l border-border/40"
          aria-label={collapsedLabel}
          title={collapsedLabel}
        >
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            className="mx-auto mt-1.5 text-muted-foreground hover:text-tape"
            onClick={onToggleCollapse}
            aria-label="Expand sidebar"
          >
            <PanelRightOpen className="size-3.5" />
          </Button>
          <span
            className="mt-2 font-mono text-[10px] tracking-widest text-muted-foreground uppercase [writing-mode:vertical-rl]"
            style={{ textOrientation: 'mixed' }}
            aria-hidden="true"
          >
            {collapsedLabel}
          </span>
        </section>
      )
    }

    const meta =
      tab === 'files'
        ? filing
          ? `${filing.form}`
          : 'No filing'
        : tab === 'xbrl'
          ? `${xbrlData?.groups.reduce((n, g) => n + g.concepts.length, 0) ?? 0} concepts`
          : ticker
            ? `${ticker} DCF`
            : 'Global DCF'

    return (
      <section
        ref={sectionRef}
        tabIndex={-1}
        data-pane="right-sidebar"
        className="panel-c flex h-full min-h-0 min-w-0 flex-col outline-none focus-visible:ring-1 focus-visible:ring-tape/30"
        aria-label="Submission sidebar"
      >
        <div className="pane-strip flex items-center gap-2">
          <div className="flex min-w-0 items-center gap-0.5">
            <TabButton
              active={tab === 'files'}
              disabled={tabsDisabled}
              onClick={() => onTabChange('files')}
            >
              Files
            </TabButton>
            <TabButton
              active={tab === 'xbrl'}
              disabled={tabsDisabled}
              onClick={() => onTabChange('xbrl')}
            >
              XBRL
            </TabButton>
            <TabButton active={tab === 'model'} onClick={() => onTabChange('model')}>
              Model
            </TabButton>
          </div>
          <span className="truncate font-mono text-[11px] text-muted-foreground/80">{meta}</span>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            className="ml-auto shrink-0 text-muted-foreground hover:text-foreground"
            onClick={onToggleCollapse}
            aria-label="Collapse sidebar"
          >
            <PanelRightClose className="size-3.5" />
          </Button>
        </div>

        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          {tab === 'files' ? (
            <SubmissionFilesPane
              filing={filing}
              activeFile={activeFile}
              usingMock={usingMock}
              fileQuery={fileQuery}
              onFileQueryChange={onFileQueryChange}
              onSelectFile={onSelectFile}
            />
          ) : tab === 'xbrl' ? (
            <XbrlTreePane
              ref={xbrlRef}
              embedded
              xbrlData={xbrlData}
              conceptQuery={conceptQuery}
              onConceptQueryChange={onConceptQueryChange}
              onSearchConcepts={onSearchConcepts}
              activeAccession={activeAccession}
              filingForm={filing?.form}
              usingMock={usingMock}
              xbrlLoading={xbrlLoading}
              loadFacts={loadFacts}
              linkedConcept={linkedConcept}
              onLinkConcept={onLinkConcept}
              collapsed={false}
              onToggleCollapse={() => {}}
            />
          ) : (
            <ModelEditorPane
              ref={modelRef}
              ticker={ticker}
              fullscreen={modelFullscreen}
              onFullscreenChange={onModelFullscreenChange}
            />
          )}
        </div>
      </section>
    )
  },
)

function TabButton({
  active,
  disabled = false,
  onClick,
  children,
}: {
  active: boolean
  disabled?: boolean
  onClick: () => void
  children: ReactNode
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      className={cn('pane-tab', active && 'pane-tab-active', disabled && 'pointer-events-none opacity-40')}
      onClick={onClick}
    >
      {children}
    </button>
  )
}
