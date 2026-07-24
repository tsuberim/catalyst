import { useEffect, useRef, type RefObject } from 'react'
import {
  cyclePaneTab,
  getSidebarFromFocus,
  isEditableTarget,
  LEFT_PANE_TABS,
  RIGHT_PANE_TABS,
} from '@/lib/shortcuts'
import type { LeftPaneTab, SidebarTab } from '@/lib/url-state'
import type { CompanyInfoPaneHandle } from '@/components/company-info-pane'
import type { FilingsPaneHandle } from '@/components/filings-pane'
import type { ReportPaneHandle } from '@/components/report-pane'
import type { XbrlTreePaneHandle } from '@/components/xbrl-tree-pane'

export type AppShortcutsRefs = {
  tickerSearch: RefObject<HTMLInputElement | null>
  filingsPane: RefObject<FilingsPaneHandle | null>
  reportPane: RefObject<ReportPaneHandle | null>
  companyPane: RefObject<CompanyInfoPaneHandle | null>
  xbrlPane: RefObject<XbrlTreePaneHandle | null>
}

export type AppShortcutsConfig = {
  inDetail: boolean
  paletteOpen: boolean
  helpOpen: boolean
  setPaletteOpen: (open: boolean) => void
  setHelpOpen: (open: boolean) => void
  setOpenHits: (open: boolean) => void
  goHome: () => void
  toggleXbrl: () => void
  toggleCompany: () => void
  focusModelTab: () => void
  getVisibleAccessions: () => string[]
  activeAccession: string | null
  onSelectFiling: (accession: string) => void
  leftPaneTab: LeftPaneTab
  sidebarTab: SidebarTab
  xbrlCollapsed: boolean
  modelFullscreen: boolean
  onLeftPaneTabChange: (tab: LeftPaneTab) => void
  onSidebarTabChange: (tab: SidebarTab) => void
}

function focusInput(input: HTMLInputElement | null) {
  input?.focus()
  input?.select()
}

export function useAppShortcuts(refs: AppShortcutsRefs, config: AppShortcutsConfig) {
  const pendingGRef = useRef<number | null>(null)
  const configRef = useRef(config)
  configRef.current = config

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const cfg = configRef.current
      const mod = e.metaKey || e.ctrlKey
      const key = e.key
      const lower = key.toLowerCase()
      const inEditable = isEditableTarget(e.target)
      const inDetailFind = mod && lower === 'f' && cfg.inDetail

      const alwaysAllowed =
        key === 'Escape' ||
        (mod && lower === 'p') ||
        (mod && lower === 'k') ||
        key === '?' ||
        inDetailFind

      if (inEditable && !alwaysAllowed) return

      if (key === 'Escape') {
        if (cfg.helpOpen) {
          e.preventDefault()
          cfg.setHelpOpen(false)
          return
        }
        if (cfg.paletteOpen) {
          e.preventDefault()
          cfg.setPaletteOpen(false)
          return
        }
        if (document.activeElement instanceof HTMLElement) {
          document.activeElement.blur()
        }
        cfg.setOpenHits(false)
        return
      }

      if (cfg.modelFullscreen) return

      if (mod && lower === 'p') {
        e.preventDefault()
        if (e.shiftKey) {
          cfg.setHelpOpen(true)
        } else {
          cfg.setPaletteOpen(true)
        }
        return
      }

      if (key === '?' && !mod) {
        e.preventDefault()
        cfg.setHelpOpen(true)
        return
      }

      if (mod && lower === 'k') {
        e.preventDefault()
        if (cfg.inDetail) {
          cfg.setPaletteOpen(true)
        } else {
          focusInput(refs.tickerSearch.current)
          cfg.setOpenHits(true)
        }
        return
      }

      if (mod && lower === 'f' && cfg.inDetail) {
        const reportSearch = document.querySelector<HTMLInputElement>(
          '[aria-label="Search in document"]',
        )
        if (reportSearch && document.activeElement === reportSearch) return
        e.preventDefault()
        refs.reportPane.current?.focusSearch()
        return
      }

      if (!cfg.inDetail) return

      if (mod && e.shiftKey && lower === 'i') {
        e.preventDefault()
        cfg.toggleCompany()
        return
      }

      if (mod && lower === 'b') {
        e.preventDefault()
        cfg.toggleXbrl()
        return
      }

      if (mod && e.shiftKey && lower === 'h') {
        e.preventDefault()
        cfg.goHome()
        return
      }

      if (lower === 'g' && !mod) {
        e.preventDefault()
        if (pendingGRef.current) window.clearTimeout(pendingGRef.current)
        pendingGRef.current = window.setTimeout(() => {
          pendingGRef.current = null
        }, 800)
        return
      }

      if (lower === 'h' && !mod && pendingGRef.current) {
        e.preventDefault()
        window.clearTimeout(pendingGRef.current)
        pendingGRef.current = null
        cfg.goHome()
        return
      }

      if (key === '.' && !mod) {
        e.preventDefault()
        refs.xbrlPane.current?.focusFilter()
        return
      }

      if (key === '0' && !mod) {
        e.preventDefault()
        refs.companyPane.current?.focusPanel()
        return
      }

      if (key === '1' && !mod) {
        e.preventDefault()
        refs.filingsPane.current?.focusPanel()
        return
      }

      if (key === '2' && !mod) {
        e.preventDefault()
        refs.reportPane.current?.focusPanel()
        return
      }

      if (key === '3' && !mod) {
        e.preventDefault()
        refs.xbrlPane.current?.focusPanel()
        return
      }

      if (key === '4' && !mod) {
        e.preventDefault()
        cfg.focusModelTab()
        return
      }

      const isSidebarArrow = key === 'ArrowLeft' || key === 'ArrowRight'
      if (isSidebarArrow && !mod) {
        const sidebar = getSidebarFromFocus(document.activeElement)
        if (sidebar === 'right' && cfg.xbrlCollapsed) return
        if (sidebar) {
          e.preventDefault()
          const direction = key === 'ArrowRight' ? 1 : -1
          if (sidebar === 'left') {
            cfg.onLeftPaneTabChange(
              cyclePaneTab(LEFT_PANE_TABS, cfg.leftPaneTab, direction),
            )
          } else {
            cfg.onSidebarTabChange(
              cyclePaneTab(RIGHT_PANE_TABS, cfg.sidebarTab, direction),
            )
          }
          return
        }
      }

      const isNext = lower === 'j' || key === 'ArrowDown'
      const isPrev = lower === 'k' || key === 'ArrowUp'
      if ((isNext || isPrev) && !mod) {
        const accessions = cfg.getVisibleAccessions()
        if (!accessions.length) return
        e.preventDefault()
        const current = cfg.activeAccession
        const idx = current ? accessions.indexOf(current) : -1
        const nextIdx = isNext
          ? idx < accessions.length - 1
            ? idx + 1
            : 0
          : idx > 0
            ? idx - 1
            : accessions.length - 1
        cfg.onSelectFiling(accessions[nextIdx])
      }
    }

    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [refs])
}
