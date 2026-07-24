import type { LeftPaneTab, SidebarTab } from '@/lib/url-state'

export type ShortcutEntry = {
  keys: string[]
  description: string
}

export type ShortcutGroup = {
  title: string
  shortcuts: ShortcutEntry[]
}

const mod = typeof navigator !== 'undefined' && /Mac/i.test(navigator.platform) ? '⌘' : 'Ctrl'
const alt = typeof navigator !== 'undefined' && /Mac/i.test(navigator.platform) ? '⌥' : 'Alt'

export const SHORTCUT_GROUPS: ShortcutGroup[] = [
  {
    title: 'Global',
    shortcuts: [
      { keys: [`${mod}P`], description: 'Command palette (search, find in report)' },
      { keys: [`${mod}K`], description: 'Command palette (detail) · focus ticker search (home)' },
      { keys: [`${mod}⇧P`, '?'], description: 'Keyboard shortcuts' },
      { keys: ['Esc'], description: 'Close palette / help, blur search' },
    ],
  },
  {
    title: 'Landing',
    shortcuts: [
      { keys: ['Enter'], description: 'Open ticker from search' },
    ],
  },
  {
    title: 'Detail view',
    shortcuts: [
      { keys: ['j', '↓'], description: 'Next filing' },
      { keys: ['k', '↑'], description: 'Previous filing' },
      { keys: [`${mod}⇧I`], description: 'Toggle company info panel' },
      { keys: [`${mod}B`], description: 'Toggle XBRL panel' },
      { keys: [`${mod}⇧H`, 'g h'], description: 'Go home' },
      { keys: [`${mod}F`], description: 'Find in report (inline bar)' },
      { keys: ['.'], description: 'Focus XBRL concept filter' },
      { keys: ['0'], description: 'Focus company info panel' },
      { keys: ['1'], description: 'Focus filings panel' },
      { keys: ['2'], description: 'Focus report panel' },
      { keys: ['3'], description: 'Focus XBRL panel' },
      { keys: ['4'], description: 'Focus DCF model editor' },
      { keys: ['←', '→'], description: 'Cycle sidebar tabs (left or right pane when focused)' },
    ],
  },
  {
    title: 'Model',
    shortcuts: [
      { keys: ['[', `${alt}[`], description: 'Previous quarter (as-of date)' },
      { keys: [']', `${alt}]`], description: 'Next quarter (as-of date)' },
    ],
  },
]

export const LEFT_PANE_TABS: readonly LeftPaneTab[] = ['filings', 'news', 'market', 'macro']
export const RIGHT_PANE_TABS: readonly SidebarTab[] = ['files', 'xbrl', 'model']

export function cyclePaneTab<T>(tabs: readonly T[], current: T, direction: -1 | 1): T {
  const index = tabs.indexOf(current)
  if (index === -1) return tabs[0]
  return tabs[(index + direction + tabs.length) % tabs.length]
}

export function isMonacoFocused(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && Boolean(target.closest('.monaco-editor'))
}

export function getSidebarFromFocus(target: EventTarget | null): 'left' | 'right' | null {
  if (!(target instanceof HTMLElement)) return null
  if (isMonacoFocused(target)) return null
  if (target.closest('[data-pane="report"]')) return null
  if (target.closest('[data-pane="left-sidebar"]')) return 'left'
  if (target.closest('[data-pane="right-sidebar"]')) return 'right'
  return null
}

export function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  if (target.isContentEditable) return true
  const tag = target.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT'
}
