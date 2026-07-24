import type { XbrlConceptEntry, XbrlConceptGroup, XbrlFact } from './types.ts'

const GROUP_ORDER = ['DEI', 'Income Statement', 'Balance Sheet', 'Cash Flow', 'Other'] as const

export function conceptStatementGroup(taxonomy: string, concept: string): string {
  if (taxonomy === 'dei') return 'DEI'
  if (/CashFlow|NetCash|ProceedsFrom|PaymentsFor|IncreaseDecreaseIn/i.test(concept)) {
    return 'Cash Flow'
  }
  if (/Assets|Liabilit|Equity|Stockholders|Payable|Receivable|Inventory|Debt|CashAnd/i.test(concept)) {
    return 'Balance Sheet'
  }
  if (/Revenue|Income|Expense|Earnings|Profit|Loss|CostOf|Operating|Gross|Tax/i.test(concept)) {
    return 'Income Statement'
  }
  return 'Other'
}

export function buildConceptGroups(facts: XbrlFact[]): XbrlConceptGroup[] {
  const map = new Map<string, XbrlConceptEntry>()
  for (const fact of facts) {
    const key = `${fact.taxonomy}:${fact.concept}`
    const row = map.get(key)
    if (row) row.factCount += 1
    else {
      map.set(key, { taxonomy: fact.taxonomy, concept: fact.concept, factCount: 1 })
    }
  }

  const byGroup = new Map<string, XbrlConceptEntry[]>()
  for (const entry of map.values()) {
    const group = conceptStatementGroup(entry.taxonomy, entry.concept)
    const list = byGroup.get(group) ?? []
    list.push(entry)
    byGroup.set(group, list)
  }

  return GROUP_ORDER.filter((id) => byGroup.has(id)).map((id) => ({
    id,
    label: id,
    concepts: (byGroup.get(id) ?? []).sort((a, b) =>
      a.concept.localeCompare(b.concept, undefined, { sensitivity: 'base' }),
    ),
  }))
}

export function buildFallbackGroups(
  concepts: Array<{ taxonomy: string; concept: string; points: number }>,
): XbrlConceptGroup[] {
  const byGroup = new Map<string, XbrlConceptEntry[]>()
  for (const row of concepts) {
    const group = conceptStatementGroup(row.taxonomy, row.concept)
    const list = byGroup.get(group) ?? []
    list.push({ taxonomy: row.taxonomy, concept: row.concept, factCount: row.points })
    byGroup.set(group, list)
  }
  return GROUP_ORDER.filter((id) => byGroup.has(id)).map((id) => ({
    id,
    label: id,
    concepts: (byGroup.get(id) ?? []).sort((a, b) =>
      a.concept.localeCompare(b.concept, undefined, { sensitivity: 'base' }),
    ),
  }))
}
