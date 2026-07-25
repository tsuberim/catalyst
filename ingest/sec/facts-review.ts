/**
 * Human-style review of extracted facts. Usage:
 *   npx tsx ingest/sec/facts-review.ts 0000320193-25-000079 [version]
 */
import fs from 'node:fs'
import path from 'node:path'
import { chunkMarkdown } from './markdown-chunks.ts'
import { filingDir } from './paths.ts'
import type { ExtractedFact } from './chunk-facts.ts'

type Flag = { severity: 'high' | 'med' | 'low'; code: string; detail: string; fact: ExtractedFact }

function latestFactsFile(dir: string, version?: number): string {
  const files = fs.readdirSync(dir).filter((f) => f.includes('.chunks.facts.v'))
  if (version != null) {
    const exact = files.find((f) => f.endsWith(`.v${version}.json`))
    if (exact) return exact
  }
  return files.sort((a, b) => {
    const va = Number.parseInt(a.match(/\.v(\d+)\.json$/)?.[1] ?? '0', 10)
    const vb = Number.parseInt(b.match(/\.v(\d+)\.json$/)?.[1] ?? '0', 10)
    return va - vb
  }).at(-1)!
}

function normStmt(s: string): string {
  return s
    .replace(/\(\d+\)/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
}

function flagFact(fact: ExtractedFact, chunkText: string, chunkIndex: number): Flag[] {
  const flags: Flag[] = []
  const { statement, quote } = fact

  if (/\(\d+\)\s*$/.test(statement) || /^\(\d+\)/.test(statement)) {
    flags.push({ severity: 'high', code: 'footnote_marker', detail: statement, fact })
  }

  if (/page\s+\d+/i.test(statement) || /^item\s+\d+\./i.test(statement)) {
    flags.push({ severity: 'high', code: 'page_index', detail: statement, fact })
  }

  if (/indexed|index value|base year/i.test(statement + quote)) {
    flags.push({ severity: 'high', code: 'chart_index', detail: statement, fact })
  }

  if (fact.kind === 'number') {
    const stmtLower = statement.toLowerCase()
    const unitLower = (fact.unit ?? '').toLowerCase()

    if (/share/i.test(stmtLower) && /usd|dollar/i.test(unitLower) && !/per share/i.test(stmtLower)) {
      flags.push({ severity: 'high', code: 'shares_as_usd', detail: `${statement} → ${fact.unit}`, fact })
    }
    if (/usd|dollar|million|billion/i.test(stmtLower) && /share/i.test(unitLower) && !/per share/i.test(stmtLower)) {
      flags.push({ severity: 'high', code: 'usd_as_shares', detail: `${statement} → ${fact.unit}`, fact })
    }
    if (/percent|%|rate/i.test(stmtLower) && /usd/i.test(unitLower)) {
      flags.push({ severity: 'high', code: 'pct_as_usd', detail: `${statement} → ${fact.unit}`, fact })
    }

    if (fact.value === 100 && /index|indexed|base/i.test(quote + statement)) {
      flags.push({ severity: 'high', code: 'indexed_base', detail: `${statement}: ${fact.value}`, fact })
    }

    if (fact.value > 0 && fact.value < 20 && /usd/i.test(unitLower) && !/per share|eps/i.test(stmtLower)) {
      if (!/percent|%/i.test(quote)) {
        flags.push({ severity: 'med', code: 'tiny_usd', detail: `${statement}: ${fact.value} ${fact.unit}`, fact })
      }
    }

    if (!fact.period && chunkText.includes('|')) {
      const pipeRows = chunkText.split('\n').filter((l) => l.includes('|'))
      const headerRows = pipeRows.filter((r) =>
        /\d{4}|september|june|march|december|year ended|three months|nine months/i.test(r),
      )
      if (headerRows.length >= 2 && pipeRows.length >= 4) {
        const rowLabel = quote.split('|').map((s) => s.trim()).filter(Boolean)[0]
        if (rowLabel && !/\d{4}/.test(quote)) {
          flags.push({
            severity: 'med',
            code: 'missing_period_table',
            detail: `${statement} (no period, multi-period table)`,
            fact,
          })
        }
      }
    }

    if (/total.*shares/i.test(stmtLower) && fact.value < 1000 && /usd/i.test(unitLower)) {
      flags.push({ severity: 'high', code: 'total_shares_wrong_unit', detail: statement, fact })
    }

    if (/authorized|authorization/i.test(stmtLower) && /repurchased|purchased|utilized/i.test(quote.toLowerCase())) {
      flags.push({ severity: 'high', code: 'auth_vs_util', detail: statement, fact })
    }
    if (/repurchased|purchased|utilized/i.test(stmtLower) && /authorized|authorization/i.test(quote.toLowerCase())) {
      flags.push({ severity: 'high', code: 'util_vs_auth', detail: statement, fact })
    }

    const quoteNums = [...quote.matchAll(/([\d,]+(?:\.\d+)?)/g)].map((m) =>
      Number.parseFloat(m[1].replace(/,/g, '')),
    )
    if (quoteNums.length > 0) {
      const maxQ = Math.max(...quoteNums)
      const val = fact.value
      const ratio = maxQ > 0 ? val / maxQ : 0
      if (ratio > 0 && (ratio < 0.001 || ratio > 1000) && maxQ > 1) {
        flags.push({
          severity: 'med',
          code: 'value_quote_mismatch',
          detail: `${statement}: value=${val} vs quote max=${maxQ}`,
          fact,
        })
      }
    }
  }

  if (fact.kind === 'text' && statement.length < 15 && /^(the|a|an)\s/i.test(statement)) {
    flags.push({ severity: 'low', code: 'vague_text', detail: statement, fact })
  }

  if (/see note|incorporated by reference|refer to/i.test(quote) && fact.kind === 'number') {
    flags.push({ severity: 'med', code: 'boilerplate_ref', detail: statement, fact })
  }

  return flags
}

async function main() {
  const accession = process.argv[2] ?? '0000320193-25-000079'
  const version = process.argv[3] ? Number.parseInt(process.argv[3], 10) : undefined
  const cik = '0000320193'
  const dir = filingDir(cik, accession)
  const base = fs.readdirSync(dir).find((f) => f.endsWith('.htm.v3.md'))!.replace(/\.v3\.md$/, '')
  const md = fs.readFileSync(path.join(dir, `${base}.v3.md`), 'utf8')
  const chunks = await chunkMarkdown(md)
  const chunksByIndex = new Map(chunks.map((c) => [c.index, c]))

  const factsFile = latestFactsFile(dir, version)
  const payload = JSON.parse(fs.readFileSync(path.join(dir, factsFile), 'utf8')) as {
    chunks: Array<{ index: number; facts: ExtractedFact[] }>
  }

  const allFlags: Array<Flag & { chunkIndex: number }> = []
  const stmtGroups = new Map<string, Array<{ chunkIndex: number; fact: ExtractedFact }>>()

  for (const entry of payload.chunks) {
    const chunk = chunksByIndex.get(entry.index)
    const chunkText = chunk?.text ?? ''
    for (const fact of entry.facts) {
      const flags = flagFact(fact, chunkText, entry.index)
      for (const f of flags) allFlags.push({ ...f, chunkIndex: entry.index })

      const key = normStmt(fact.statement)
      if (!stmtGroups.has(key)) stmtGroups.set(key, [])
      stmtGroups.get(key)!.push({ chunkIndex: entry.index, fact })
    }
  }

  // Same statement, different values without period disambiguation
  const dupIssues: Array<{ stmt: string; facts: ExtractedFact[]; chunkIndex: number }> = []
  for (const [entry] of payload.chunks.flatMap((c) => c.facts.map((f) => [c.index, f] as const))) {
    void entry
  }
  for (const entry of payload.chunks) {
    const byStmt = new Map<string, ExtractedFact[]>()
    for (const fact of entry.facts) {
      const k = normStmt(fact.statement)
      if (!byStmt.has(k)) byStmt.set(k, [])
      byStmt.get(k)!.push(fact)
    }
    for (const [stmt, facts] of byStmt) {
      if (facts.length < 2) continue
      const values = new Set(facts.map((f) => (f.kind === 'number' ? `${f.value}|${f.unit}|${f.period ?? ''}` : f.statement)))
      if (values.size > 1) {
        const periods = facts.filter((f) => f.kind === 'number' && f.period).length
        if (periods < facts.length - 1) {
          dupIssues.push({ stmt, facts, chunkIndex: entry.index })
        }
      }
    }
  }

  const totalFacts = payload.chunks.reduce((n, c) => n + c.facts.length, 0)
  console.log(`\n=== REVIEW ${accession} (${factsFile}) ===`)
  console.log(`Total facts: ${totalFacts}`)

  const byCode = new Map<string, number>()
  for (const f of allFlags) byCode.set(f.code, (byCode.get(f.code) ?? 0) + 1)
  console.log(`\nFlags: ${allFlags.length}`)
  for (const [code, n] of [...byCode.entries()].sort((a, b) => b[1] - a[1])) {
    console.log(`  ${code}: ${n}`)
  }

  const high = allFlags.filter((f) => f.severity === 'high')
  if (high.length > 0) {
    console.log('\nHIGH severity:')
    for (const f of high.slice(0, 30)) {
      console.log(`  [${f.chunkIndex}] ${f.code}: ${f.detail}`)
      if (f.fact.kind === 'number') {
        console.log(`    value=${f.fact.value} unit=${f.fact.unit} period=${f.fact.period ?? '—'}`)
        console.log(`    quote: ${f.fact.quote.slice(0, 100)}`)
      }
    }
  }

  if (dupIssues.length > 0) {
    console.log(`\nDuplicate statements in chunk (${dupIssues.length}):`)
    for (const d of dupIssues.slice(0, 15)) {
      console.log(`  [${d.chunkIndex}] "${d.stmt}"`)
      for (const f of d.facts) {
        if (f.kind === 'number') {
          console.log(`    ${f.value} ${f.unit} period=${f.period ?? '—'}`)
        }
      }
    }
  }

  const med = allFlags.filter((f) => f.severity === 'med')
  if (med.length > 0) {
    console.log('\nMED severity (sample):')
    for (const f of med.slice(0, 20)) {
      console.log(`  [${f.chunkIndex}] ${f.code}: ${f.detail}`)
    }
  }
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
