export type XbrlPeriod =
  | { kind: 'instant'; instant: string }
  | { kind: 'duration'; start: string; end: string }

export type XbrlAxisMember = {
  axis: string
  member: string
  kind: 'explicit' | 'typed'
  typedValue?: string
}

export type XbrlContext = {
  id: string
  entity: { scheme: string; identifier: string }
  period: XbrlPeriod
  segment: XbrlAxisMember[]
}

export type XbrlUnit = {
  id: string
  measure: string
}

export type XbrlFact = {
  id?: string
  taxonomy: string
  concept: string
  contextRef: string
  unitRef?: string
  decimals?: number
  value: string
  numericValue?: number
}

export type XbrlConceptEntry = {
  taxonomy: string
  concept: string
  factCount: number
}

export type XbrlConceptGroup = {
  id: string
  label: string
  concepts: XbrlConceptEntry[]
}

export type XbrlFilingResponse = {
  source: 'instance' | 'companyfacts'
  instanceFile: string | null
  hint: string | null
  contexts: XbrlContext[]
  units: XbrlUnit[]
  facts: XbrlFact[]
  groups: XbrlConceptGroup[]
}
