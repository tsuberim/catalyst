import { fetchFilingDocument, fetchFilingIndex } from '../document.ts'
import { getFiling, listConcepts } from '../query.ts'
import { buildConceptGroups, buildFallbackGroups } from './groups.ts'
import { parseInstance } from './instance.ts'
import type { XbrlFilingResponse } from './types.ts'

export async function findInstanceFile(
  cik: string,
  accession: string,
  primaryDocument: string | null,
): Promise<string | null> {
  if (!primaryDocument) return null

  const items = await fetchFilingIndex(cik, accession, primaryDocument)
  const names = new Set(items.map((item) => item.name))

  const derived = primaryDocument.replace(/\.(htm|html)$/i, '_htm.xml')
  if (names.has(derived)) return derived

  const htmXml = items.map((item) => item.name).filter((name) => /_htm\.xml$/i.test(name))
  if (htmXml.length === 0) return null
  if (htmXml.length === 1) return htmXml[0]

  const base = primaryDocument.replace(/\.[^.]+$/, '')
  return htmXml.find((name) => name.startsWith(base)) ?? htmXml[0]
}

export async function loadFilingXbrl(cik: string, accession: string): Promise<XbrlFilingResponse> {
  const filing = getFiling(accession)
  if (!filing) throw new Error('Filing not found')

  const instanceFile = await findInstanceFile(cik, accession, filing.primary_document)
  if (instanceFile) {
    const xml = await fetchFilingDocument(cik, accession, instanceFile)
    const parsed = parseInstance(xml)
    return {
      source: 'instance',
      instanceFile,
      hint: null,
      contexts: parsed.contexts,
      units: parsed.units,
      facts: parsed.facts,
      groups: buildConceptGroups(parsed.facts),
    }
  }

  const concepts = listConcepts(cik, { accession, limit: 500 })
  const hint = filing.form?.startsWith('4')
    ? 'Form 4 filings do not include XBRL.'
    : 'No instance document found; showing aggregated companyfacts (no context or dimensions).'

  return {
    source: 'companyfacts',
    instanceFile: null,
    hint,
    contexts: [],
    units: [],
    facts: [],
    groups: buildFallbackGroups(concepts),
  }
}
