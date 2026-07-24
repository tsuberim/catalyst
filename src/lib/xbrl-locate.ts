export type LinkedConcept = {
  taxonomy: string
  concept: string
}

export type XbrlLocateResult = {
  elements: HTMLElement[]
  matchCount: number
}

function escapeAttr(value: string): string {
  return typeof CSS !== 'undefined' && 'escape' in CSS ? CSS.escape(value) : value
}

/** Find inline XBRL elements tagged with taxonomy:concept in rendered SEC HTML. */
export function locateConceptElements(
  root: HTMLElement,
  taxonomy: string,
  concept: string,
): HTMLElement[] {
  const fullName = `${taxonomy}:${concept}`
  const exact = root.querySelectorAll<HTMLElement>(`[name="${escapeAttr(fullName)}"]`)
  if (exact.length) return [...exact]

  const suffix = root.querySelectorAll<HTMLElement>(`[name$=":${escapeAttr(concept)}"]`)
  if (suffix.length) return [...suffix]

  return []
}

export function clearXbrlHighlights(root: HTMLElement): void {
  root.querySelectorAll<HTMLElement>('.report-xbrl-highlight').forEach((el) => {
    el.classList.remove('report-xbrl-highlight', 'report-xbrl-highlight-active')
  })
}

/** Highlight all matches; scroll to the first. Returns null when nothing found. */
export function highlightConcept(
  root: HTMLElement,
  taxonomy: string,
  concept: string,
): XbrlLocateResult | null {
  clearXbrlHighlights(root)

  const elements = locateConceptElements(root, taxonomy, concept)
  if (!elements.length) return null

  elements.forEach((el, i) => {
    el.classList.add('report-xbrl-highlight')
    if (i === 0) el.classList.add('report-xbrl-highlight-active')
  })

  elements[0]?.scrollIntoView({ block: 'center', behavior: 'smooth' })

  return { elements, matchCount: elements.length }
}
