const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT'])

function isHighlightableTextNode(node: Text): boolean {
  const parent = node.parentElement
  if (!parent) return false
  if (parent.closest('mark.report-highlight')) return false
  if (SKIP_TAGS.has(parent.tagName)) return false
  return (node.textContent?.length ?? 0) > 0
}

export function clearHighlights(root: HTMLElement): void {
  root.querySelectorAll('mark.report-highlight').forEach((mark) => {
    const parent = mark.parentNode
    if (!parent) return
    parent.replaceChild(document.createTextNode(mark.textContent ?? ''), mark)
    parent.normalize()
  })
}

/** Case-insensitive literal search; wraps matches in `<mark class="report-highlight">`. */
export function highlightMatches(root: HTMLElement, query: string): HTMLElement[] {
  clearHighlights(root)

  const needle = query.trim()
  if (!needle) return []

  const lowerNeedle = needle.toLowerCase()
  const matches: HTMLElement[] = []

  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  const textNodes: Text[] = []

  let node: Node | null
  while ((node = walker.nextNode())) {
    if (node instanceof Text && isHighlightableTextNode(node)) {
      textNodes.push(node)
    }
  }

  for (const textNode of textNodes) {
    const text = textNode.textContent ?? ''
    const lowerText = text.toLowerCase()
    if (!lowerText.includes(lowerNeedle)) continue

    const fragment = document.createDocumentFragment()
    let lastIndex = 0
    let idx = lowerText.indexOf(lowerNeedle, lastIndex)

    while (idx !== -1) {
      if (idx > lastIndex) {
        fragment.appendChild(document.createTextNode(text.slice(lastIndex, idx)))
      }
      const mark = document.createElement('mark')
      mark.className = 'report-highlight'
      mark.textContent = text.slice(idx, idx + needle.length)
      fragment.appendChild(mark)
      matches.push(mark)
      lastIndex = idx + needle.length
      idx = lowerText.indexOf(lowerNeedle, lastIndex)
    }

    if (lastIndex < text.length) {
      fragment.appendChild(document.createTextNode(text.slice(lastIndex)))
    }

    textNode.parentNode?.replaceChild(fragment, textNode)
  }

  return matches
}

export function setActiveHighlight(root: HTMLElement, index: number): void {
  const marks = root.querySelectorAll<HTMLElement>('mark.report-highlight')
  marks.forEach((mark, i) => {
    mark.classList.toggle('report-highlight-active', i === index)
  })
  const active = marks[index]
  if (active) {
    active.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }
}
