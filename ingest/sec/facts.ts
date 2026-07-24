import type { FactRow } from './repo.ts'

export type SecCompanyFacts = {
  cik: number | string
  entityName: string
  facts: Record<
    string,
    Record<
      string,
      {
        label?: string
        units: Record<
          string,
          Array<{
            end?: string
            start?: string
            val: number
            accn: string
            fy?: number
            fp?: string
            form?: string
            filed?: string
            frame?: string
          }>
        >
      }
    >
  >
}

export function factsFromCompanyFacts(cik: string, payload: SecCompanyFacts): FactRow[] {
  const rows: FactRow[] = []
  for (const [taxonomy, concepts] of Object.entries(payload.facts ?? {})) {
    for (const [concept, meta] of Object.entries(concepts)) {
      for (const [unit, points] of Object.entries(meta.units ?? {})) {
        for (const point of points) {
          rows.push({
            cik,
            accession_number: point.accn,
            taxonomy,
            concept,
            unit,
            end_date: point.end ?? null,
            start_date: point.start ?? null,
            value: point.val,
            fy: point.fy ?? null,
            fp: point.fp ?? null,
            form: point.form ?? null,
            filed: point.filed ?? null,
            frame: point.frame ?? null,
          })
        }
      }
    }
  }
  return rows
}
