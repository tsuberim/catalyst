/**
 * Build facts cache using deterministic extraction (no LLM). Usage:
 *   npx tsx ingest/sec/facts-extract-deterministic.ts 0000320193-25-000079
 */
import fs from 'node:fs'
import path from 'node:path'
import { chunkMarkdown } from './markdown-chunks.ts'
import { hashChunkText, isChunkTooVagueForExtraction } from './chunk-facts.ts'
import { extractDeterministicFacts } from './table-facts.ts'
import { filingDir } from './paths.ts'

const FACTS_CACHE_VERSION = 28

async function main() {
  const accession = process.argv[2] ?? '0000320193-25-000079'
  const cik = '0000320193'
  const dir = filingDir(cik, accession)
  const base = fs.readdirSync(dir).find((f) => f.endsWith('.htm.v3.md'))!.replace(/\.v3\.md$/, '')
  const md = fs.readFileSync(path.join(dir, `${base}.v3.md`), 'utf8')
  const chunks = await chunkMarkdown(md)

  const entries = chunks.map((chunk) => {
    const textHash = hashChunkText(chunk.text)
    if (isChunkTooVagueForExtraction(chunk)) {
      return { index: chunk.index, textHash, facts: [], extracted: true }
    }
    const facts = extractDeterministicFacts(chunk)
    return { index: chunk.index, textHash, facts, extracted: true }
  })

  const totalFacts = entries.reduce((n, e) => n + e.facts.length, 0)
  const withFacts = entries.filter((e) => e.facts.length > 0).length

  const payload = {
    accession,
    filename: `${base}.htm`,
    model: 'deterministic',
    configured: true,
    chunks: entries,
    cached: true,
    extracting: false,
    progress: { completed: chunks.length, total: chunks.length },
    stats: {
      extracted: totalFacts,
      rejectedQuote: 0,
      rejectedInvalid: 0,
      rejectedPeriod: 0,
      rejectedProcedural: 0,
      rejectedVerbatim: 0,
      rejectedInference: 0,
      llmEmpty: 0,
      skippedVague: entries.filter((_, i) => isChunkTooVagueForExtraction(chunks[i])).length,
    },
  }

  const outPath = path.join(dir, `${base}.chunks.facts.v${FACTS_CACHE_VERSION}.json`)
  fs.writeFileSync(outPath, JSON.stringify(payload))
  console.log(`Wrote ${outPath}`)
  console.log(`Chunks: ${chunks.length}, with facts: ${withFacts}, total facts: ${totalFacts}`)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
