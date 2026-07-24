import type { XbrlAxisMember, XbrlContext, XbrlFact, XbrlPeriod, XbrlUnit } from './types.ts'

const SKIP_FACT_TAGS = new Set(['context', 'unit', 'schemaRef', 'link'])

function localName(qname: string): string {
  const i = qname.lastIndexOf(':')
  return i === -1 ? qname : qname.slice(i + 1)
}

function parseAttrs(attrStr: string): Record<string, string> {
  const attrs: Record<string, string> = {}
  for (const m of attrStr.matchAll(/([\w:-]+)\s*=\s*"([^"]*)"/g)) {
    attrs[m[1]] = m[2]
  }
  return attrs
}

function parsePeriod(body: string): XbrlPeriod {
  const instant = body.match(/<instant>([^<]+)/)?.[1]?.trim()
  if (instant) return { kind: 'instant', instant }
  const start = body.match(/<startDate>([^<]+)/)?.[1]?.trim() ?? ''
  const end = body.match(/<endDate>([^<]+)/)?.[1]?.trim() ?? ''
  return { kind: 'duration', start, end }
}

function parseSegment(body: string): XbrlAxisMember[] {
  const segment: XbrlAxisMember[] = []
  for (const m of body.matchAll(
    /<(?:xbrldi:)?explicitMember\s+dimension="([^"]+)"[^>]*>([^<]+)/g,
  )) {
    segment.push({
      axis: localName(m[1]),
      member: localName(m[2].trim()),
      kind: 'explicit',
    })
  }
  for (const m of body.matchAll(/<(?:xbrldi:)?typedMember\s+dimension="([^"]+)"[^>]*>([^<]+)/g)) {
    segment.push({
      axis: localName(m[1]),
      member: '',
      kind: 'typed',
      typedValue: m[2].trim(),
    })
  }
  return segment
}

export function parseContexts(xml: string): XbrlContext[] {
  const contexts: XbrlContext[] = []
  for (const m of xml.matchAll(/<context\s+id="([^"]+)"[^>]*>([\s\S]*?)<\/context>/g)) {
    const body = m[2]
    contexts.push({
      id: m[1],
      entity: {
        scheme: body.match(/<identifier\s+scheme="([^"]+)"/)?.[1] ?? '',
        identifier: body.match(/<identifier[^>]*>([^<]+)/)?.[1]?.trim() ?? '',
      },
      period: parsePeriod(body),
      segment: parseSegment(body),
    })
  }
  return contexts
}

export function parseUnits(xml: string): XbrlUnit[] {
  const units: XbrlUnit[] = []
  for (const m of xml.matchAll(/<unit\s+id="([^"]+)"[^>]*>([\s\S]*?)<\/unit>/g)) {
    const body = m[2]
    const simple = body.match(/<measure>([^<]+)/)?.[1]
    if (simple) {
      units.push({ id: m[1], measure: localName(simple.trim()) })
      continue
    }
    const num = body.match(/unitNumerator[\s\S]*?<measure>([^<]+)/)?.[1]
    const den = body.match(/unitDenominator[\s\S]*?<measure>([^<]+)/)?.[1]
    units.push({
      id: m[1],
      measure: num && den ? `${localName(num.trim())}/${localName(den.trim())}` : m[1],
    })
  }
  return units
}

export function parseFacts(xml: string): XbrlFact[] {
  const facts: XbrlFact[] = []
  const re =
    /<(?:([\w.-]+):)?([\w][\w.-]*)\s+([^>]*?\bcontextRef="([^"]+)"[^>]*?)(\/?)>([\s\S]*?)<\/(?:\1:)?\2>/g

  for (const m of xml.matchAll(re)) {
    const prefix = m[1]?.replace(/:$/, '') ?? ''
    const local = m[2]
    if (SKIP_FACT_TAGS.has(local)) continue

    const attrs = parseAttrs(m[3])
    const value = m[6]?.trim() ?? ''
    const decimalsRaw = attrs.decimals
    const decimals =
      decimalsRaw != null && decimalsRaw !== '' ? Number.parseInt(decimalsRaw, 10) : undefined
    const numericValue = /^-?\d+(\.\d+)?$/.test(value) ? Number.parseFloat(value) : undefined

    facts.push({
      id: attrs.id,
      taxonomy: prefix || 'unknown',
      concept: local,
      contextRef: attrs.contextRef ?? m[4],
      unitRef: attrs.unitRef,
      decimals: Number.isFinite(decimals) ? decimals : undefined,
      value,
      numericValue,
    })
  }
  return facts
}

export function parseInstance(xml: string): {
  contexts: XbrlContext[]
  units: XbrlUnit[]
  facts: XbrlFact[]
} {
  return {
    contexts: parseContexts(xml),
    units: parseUnits(xml),
    facts: parseFacts(xml),
  }
}

// ponytail: regex parser, upgrade to DOM/XML parser if malformed filings appear
if (import.meta.url === `file://${process.argv[1]}`) {
  const sample = `<context id="c-1"><entity><identifier scheme="http://www.sec.gov/CIK">1</identifier></entity><period><instant>2026-03-28</instant></period></context>
<unit id="usd"><measure>iso4217:USD</measure></unit>
<dei:DocumentType contextRef="c-1">10-Q</dei:DocumentType>
<us-gaap:Assets contextRef="c-1" unitRef="usd" decimals="-6">100</us-gaap:Assets>`
  const parsed = parseInstance(sample)
  console.assert(parsed.contexts.length === 1 && parsed.contexts[0].period.kind === 'instant')
  console.assert(parsed.units[0].measure === 'USD')
  console.assert(parsed.facts.length === 2 && parsed.facts[1].numericValue === 100)
  console.log('xbrl instance parser ok')
}
