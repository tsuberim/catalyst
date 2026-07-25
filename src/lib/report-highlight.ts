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

function escapeRegexChar(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function collectTextNodes(root: HTMLElement): Text[] {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  const textNodes: Text[] = []
  let node: Node | null
  while ((node = walker.nextNode())) {
    if (node instanceof Text && isHighlightableTextNode(node)) {
      textNodes.push(node)
    }
  }
  return textNodes
}

/** Search probes for fact quotes (markdown tables, footnotes, prose). */
export function quoteHighlightProbes(query: string): string[] {
  const trimmed = query.trim()
  if (!trimmed) return []

  const probes: string[] = []
  const push = (value: string | undefined | null) => {
    const v = value?.replace(/\s+/g, ' ').trim()
    if (v && v.length >= 2 && !probes.includes(v)) probes.push(v)
  }

  push(trimmed)
  push(trimmed.replace(/^\(\d+\)\s+/, ''))

  if (trimmed.includes('|')) {
    const cells = trimmed.split('|').map((c) => c.trim()).filter(Boolean)
    for (const cell of cells) push(cell)
    if (cells.length >= 2) {
      push(cells.join(' '))
      push(`${cells[0]} ${cells[1]}`)
    }
    const label = cells[0]
    const numberCell = cells.find((c) => /[\d,]+(?:\.\d+)?/.test(c))
    if (label && numberCell) {
      push(`${label} ${numberCell.replace(/^\$\s*/, '')}`)
      push(numberCell.replace(/^\$\s*/, ''))
    }
  }

  const amount = trimmed.match(/\$\s*([\d,]+(?:\.\d+)?)/)
  if (amount) push(`$${amount[1]}`)

  return probes
}

/** Case-insensitive literal search; wraps matches in `<mark class="report-highlight">`. */
export function highlightMatches(root: HTMLElement, query: string, clearFirst = true): HTMLElement[] {
  if (clearFirst) clearHighlights(root)

  const needle = query.trim()
  if (!needle) return []

  const lowerNeedle = needle.toLowerCase()
  const matches: HTMLElement[] = []

  for (const textNode of collectTextNodes(root)) {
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

function highlightRegexMatches(root: HTMLElement, pattern: RegExp, clearFirst = true): HTMLElement[] {
  if (clearFirst) clearHighlights(root)

  const matches: HTMLElement[] = []

  for (const textNode of collectTextNodes(root)) {
    const text = textNode.textContent ?? ''
    const regex = new RegExp(pattern.source, pattern.flags)
    const fragment = document.createDocumentFragment()
    let lastIndex = 0
    const nodeMatches: HTMLElement[] = []
    let match: RegExpExecArray | null

    while ((match = regex.exec(text)) !== null) {
      const start = match.index
      const end = start + match[0].length
      if (start > lastIndex) {
        fragment.appendChild(document.createTextNode(text.slice(lastIndex, start)))
      }
      const mark = document.createElement('mark')
      mark.className = 'report-highlight'
      mark.textContent = text.slice(start, end)
      fragment.appendChild(mark)
      nodeMatches.push(mark)
      lastIndex = end
      if (match[0].length === 0) regex.lastIndex++
    }

    if (nodeMatches.length === 0) continue

    if (lastIndex < text.length) {
      fragment.appendChild(document.createTextNode(text.slice(lastIndex)))
    }

    textNode.parentNode?.replaceChild(fragment, textNode)
    matches.push(...nodeMatches)
  }

  return matches
}

function highlightFlexibleTokens(root: HTMLElement, query: string, clearFirst: boolean): HTMLElement[] {
  const tokens = query.replace(/\|/g, ' ').split(/\s+/).filter((t) => t.length > 1 || /\d/.test(t))
  if (tokens.length <= 1) return []

  const pattern = new RegExp(tokens.map(escapeRegexChar).join('[\\s\\u00a0]+'), 'i')
  return highlightRegexMatches(root, pattern, clearFirst)
}

/** Literal match first, then table-cell probes, then whitespace-flexible regex between tokens. */
export function highlightQuote(root: HTMLElement, query: string): HTMLElement[] {
  const needle = query.trim()
  if (!needle) return []

  clearHighlights(root)

  for (const probe of quoteHighlightProbes(needle)) {
    const matches = highlightMatches(root, probe, false)
    if (matches.length > 0) return matches
  }

  const flexible = highlightFlexibleTokens(root, needle, false)
  if (flexible.length > 0) return flexible

  return highlightFlexibleTokens(root, needle.replace(/\s+/g, ' '), false)
}

/** Index of the first match in `scope`, preferring text outside `.chunk-facts`. */
export function firstMatchIndexInScope(matches: HTMLElement[], scope: HTMLElement | null): number {
  if (matches.length === 0) return -1

  const inScope = scope ? matches.filter((mark) => scope.contains(mark)) : matches
  const candidates = inScope.filter((mark) => !mark.closest('.chunk-facts'))
  const pick = candidates.length > 0 ? candidates : inScope.length > 0 ? inScope : matches
  const mark = pick[0]
  if (!mark) return 0
  const idx = matches.indexOf(mark)
  return idx >= 0 ? idx : 0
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
