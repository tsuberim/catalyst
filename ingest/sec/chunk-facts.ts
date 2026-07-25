import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import {
  canonicalFactPeriod,
  isValidFactPeriod,
  parseFactPeriod,
  type ParsedPeriod,
} from '../../src/lib/fact-period.ts'
import { filingDir } from './paths.ts'
import { getFilingMarkdownChunks, type MarkdownChunk } from './markdown-chunks.ts'
import { isAmountFragmentStart, isLabelOnlyBody, splitSentences } from './markdown-chunks.ts'
import { supplementChunkFacts } from './table-facts.ts'

export { canonicalFactPeriod, isValidFactPeriod, parseFactPeriod, type ParsedPeriod }

/** Bump when extraction logic or prompt changes (invalidates cached facts files). */
const FACTS_CACHE_VERSION = 28
const DEFAULT_MODEL = 'llama3.2:3b'
const DEFAULT_OLLAMA_BASE_URL = 'http://localhost:11434'
const DEFAULT_CONCURRENCY = 4
const DEFAULT_BATCH_SIZE = 1
const MAX_CONCURRENCY = 32
const MAX_BATCH_SIZE = 8

const EXTRACTION_WORKFLOW = `EXTRACTION WORKFLOW (follow in order):
1. Read the ENTIRE excerpt — SECTION line (if present) names the note/table; body text and tables follow.
2. If the excerpt has NO dollar amounts, share counts, or percentages AND is only a heading or category label → return {"facts":[]} — do not invent facts.
3. For EACH quantified metric (dollars, shares, %, ratios): kind=number — extract separately; quote must include the number (full table row or sentence).
4. For table rows: quote = the complete pipe row (label + values), not the label cell alone.
5. For "$X, if recognized/would impact...": quote = the full sentence that names what $X is; statement = metric name for $X.
6. For qualitative disclosures without numbers: kind=text — restate what the quote says; never infer dominance, share, or leadership not in the quote.
7. One sentence may yield multiple number facts (e.g. share count AND dollar spend).`

const FIELD_RULES = `FIELD ROLES:
- "quote": verbatim excerpt from the excerpt — full table row or complete sentence with the number; used for citation/highlight.
- "statement": metric label (number facts) or faithful restatement (text facts).

For kind=number:
- "statement": metric name ONLY — e.g. "Net sales", "Common stock repurchased (shares)", "Total lease liabilities"
- No numbers, dates, units, or dollar amounts in statement — use value, unit, period instead.
- "value": numeric amount from quote (scale millions/billions correctly)
- "unit": USD, USD billions, shares, percent, etc.
- "period": canonical when stated — YYYY-MM-DD, FY2025-Q3, FY2024, or 2025; omit if none

For kind=text:
- "statement": concise restatement of concrete info in the quote — not interpretive labels

EXAMPLES:
  quote: "During 2025, the Company repurchased 402 million shares of its common stock for $ 89.3 billion."
  → TWO facts: (shares: 402000000) + (spend: 89300000000 USD)
  quote: "| Total lease liabilities | 13,620 |"
  → statement: "Total lease liabilities", value: 13620, quote includes 13,620
  quote: "...gross unrecognized tax benefits was $23.2 billion, of which $10.6 billion, if recognized, would impact the Company's effective tax rate."
  → statement: "Unrecognized tax benefits (effective tax rate impact portion)", value: 10.6, unit: USD billions
  quote: "The Company's customers are primarily in the consumer, SMB, education, enterprise, and government markets."
  → kind=text, statement restates segments — NOT "market dominance"

SKIP (return no fact): boilerplate, filer status checkboxes, form instructions, TOC, signatures, label-only rows with no numbers.`

const SYSTEM_PROMPT = `Extract up to 5 financially material facts from SEC filing text for financial analysis and modeling. Return JSON only: {"facts":[{"kind":"number","statement":"Net sales","value":394.3,"unit":"USD billions","period":"FY2024","quote":"Net sales increased 12% to $394.3 billion in fiscal 2024."}]}.

${EXTRACTION_WORKFLOW}

${FIELD_RULES}

INCLUDE: revenue, earnings, margins, EPS, cash flow, debt, liquidity, segment metrics, guidance, buybacks, dividends, capex, quantified risks.
EXCLUDE: boilerplate, filer status, form instructions, checkbox prompts, definition-only text, TOC, signatures.`

const BATCH_SYSTEM_PROMPT = `Extract up to 5 financially material facts per SEC filing excerpt. Return JSON: {"chunks":[{"index":0,"facts":[...]},{"index":1,"facts":[]}]}.

Each excerpt is labeled [CHUNK N]. Return exactly one entry per labeled chunk.

${EXTRACTION_WORKFLOW}

${FIELD_RULES}

INCLUDE: revenue, earnings, margins, EPS, cash flow, debt, liquidity, segment metrics, guidance, buybacks, dividends, capex, quantified risks.
EXCLUDE: boilerplate, filer status, form instructions, checkbox prompts, definition-only text, TOC, signatures.`

const USER_PROMPT =
  'Extract financially material facts from the excerpt below. Use SECTION for context when naming metrics. Return {"facts":[]} if the excerpt has no quantifiable financial data.'

const BATCH_USER_PROMPT =
  'Extract financially material facts per [CHUNK N] excerpt. Use SECTION for context. Return empty facts[] for excerpts with no quantifiable data.'

export type ExtractedFact =
  | {
      kind: 'number'
      statement: string
      value: number
      unit: string
      period?: string
      quote: string
    }
  | {
      kind: 'text'
      statement: string
      quote: string
    }

export type ChunkFactsEntry = {
  index: number
  textHash: string
  facts: ExtractedFact[]
  /** True once LLM extraction finished for this chunk (even if facts is empty). */
  extracted?: boolean
  error?: string
}

export type FactExtractionStats = {
  extracted: number
  rejectedQuote: number
  rejectedInvalid: number
  rejectedPeriod: number
  rejectedProcedural: number
  rejectedVerbatim: number
  rejectedInference: number
  llmEmpty: number
  skippedVague: number
}

export type FilingChunkFacts = {
  accession: string
  filename: string
  model: string
  configured: boolean
  chunks: ChunkFactsEntry[]
  cached: boolean
  extracting?: boolean
  progress?: { completed: number; total: number }
  stats?: FactExtractionStats
  error?: string
}

export type GetFilingChunkFactsOptions = {
  /** When false, return partial cache immediately and extract missing chunks in background. */
  wait?: boolean
}

function factsCachePath(cik: string, accession: string, filename: string): string {
  const safe = filename.replace(/[/\\]/g, '__')
  return path.join(
    filingDir(cik, accession),
    `${safe}.chunks.facts.v${FACTS_CACHE_VERSION}.json`,
  )
}

function extractionJobKey(cik: string, accession: string, filename: string): string {
  return `${cik}:${accession}:${filename}:v${FACTS_CACHE_VERSION}`
}

const activeExtractions = new Map<string, Promise<FilingChunkFacts>>()
const extractionProgress = new Map<string, { completed: number; total: number }>()

export function hashChunkText(text: string): string {
  return crypto.createHash('sha256').update(text).digest('hex').slice(0, 16)
}

/** Collapse whitespace for quote-in-text matching. */
export function normalizeWhitespace(text: string): string {
  return text.replace(/\s+/g, ' ').trim()
}

const FUZZY_TOKEN_THRESHOLD = 0.8

/** Lowercase, collapse whitespace, soften punctuation for fuzzy matching. */
export function normalizeForMatch(text: string): string {
  return text
    .toLowerCase()
    .replace(/[\u2018\u2019']/g, "'")
    .replace(/[\u201c\u201d"]/g, '"')
    .replace(/[$,\u00a0]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function tokenize(text: string): string[] {
  return normalizeForMatch(text).split(/\s+/).filter(Boolean)
}

/** Fraction of quote tokens found in order within text tokens. */
export function tokenMatchScore(quote: string, text: string): number {
  const quoteTokens = tokenize(quote)
  const textTokens = tokenize(text)
  if (quoteTokens.length === 0 || textTokens.length === 0) return 0
  let ti = 0
  let matched = 0
  for (const qt of quoteTokens) {
    while (ti < textTokens.length && textTokens[ti] !== qt) ti++
    if (ti >= textTokens.length) break
    matched++
    ti++
  }
  return matched / quoteTokens.length
}

const MIN_EXTRACT_BODY_CHARS = 120
const MIN_EXTRACT_SENTENCES = 2
const SENTENCE_END_RE = /[.!?]["')\]]*$/

const LIKELY_VERB_RE =
  /\b(?:is|are|was|were|has|have|had|will|would|may|might|must|shall|can|could|be|been|being|require|requires|required|include|includes|including|provide|provides|authorized|reported|increased|decreased|rose|fell|generated|expects|expected|believe|use|uses|using|implement|enable|allow|support|depend|rely|face|subject|expose|cause|result|lead|affect|interfere|conduct|investigate|continue|maintain|operate|offer|sell|purchase|receive|pay|owe|own|hold|employ|serve|compete|develop|design|manufacture|distribute|incurred|recognize|record|allocate|evaluate|determine|estimate|calculate|project|forecast|anticipate|plan|intend|commit|agree|enter|acquire|dispose|merge|restructure|violate|breach|comply|authorize|announced|reported|experienced|suffered|incurred|recognized|recorded|generated|produced|delivered|achieved|attained|obtained|secured|granted|approved|adopted|implemented|deployed|launched|introduced|expanded|reduced|eliminated|terminated|ceased|discontinued|withdrew|withheld|forfeited|waived|suspended|delayed|postponed|accelerated|extended|renewed|modified|amended|revised|updated|upgraded|downgraded|reclassified|restated|corrected|adjusted|allocated|assigned|transferred|contributed|distributed|declared|paid|repurchased|retired|issued|offered|sold|acquired|merged|consolidated|combined|separated|spun|divested|invested|financed|borrowed|lent|leased|rented|licensed|franchised|partnered|collaborated|contracted|subcontracted|outsourced|insourced|centralized|decentralized|standardized|customized|configured|integrated|migrated|converted|transformed|digitized|automated|manual|monitor|monitors|monitored|detect|detects|detected|prevent|prevents|prevented|protect|protects|protected|secure|secures|secured|encrypt|encrypts|encrypted|authenticate|authenticates|authenticated)\b/i

function stripMarkdownHeaders(text: string): string {
  return text
    .split('\n')
    .filter((line) => !/^#{1,6}\s+/.test(line.trim()))
    .join('\n')
    .trim()
}

function hasLikelyVerb(text: string): boolean {
  return LIKELY_VERB_RE.test(text)
}

function headerTitle(headerPath: string[]): string | null {
  const last = headerPath.at(-1)
  if (!last) return null
  return last.replace(/^#{1,6}\s+/, '').trim()
}

/** Skip LLM extraction when chunk body lacks enough context for meaningful facts. */
export function isChunkTooVagueForExtraction(chunk: MarkdownChunk): boolean {
  const body = stripMarkdownHeaders(chunk.text)
  if (!body) return true
  if (isLabelOnlyBody(chunk.text)) return true

  const sentences = splitSentences(body)
  const hasNumbers = /\d/.test(body)

  if (body.length < MIN_EXTRACT_BODY_CHARS && sentences.length < MIN_EXTRACT_SENTENCES && !hasNumbers) {
    if (hasLikelyVerb(body) && SENTENCE_END_RE.test(body.trim()) && body.split(/\s+/).length >= 8) {
      return false
    }
    return true
  }

  const title = headerTitle(chunk.headerPath)
  if (title && normalizeForMatch(body) === normalizeForMatch(title)) return true

  if (sentences.length <= 1 && body.length < 200 && !hasNumbers && !hasLikelyVerb(body)) {
    return true
  }

  // Mid-sentence fragment: no terminal punctuation and starts mid-clause.
  if (
    !SENTENCE_END_RE.test(body.trim()) &&
    body.length < MIN_EXTRACT_BODY_CHARS &&
    /^[a-z(]/.test(body.trim()) &&
    !hasNumbers
  ) {
    return true
  }

  return false
}

/** True when >=80% of quote tokens appear in order in chunk text. */
export function fuzzyQuoteMatch(quote: string, chunkText: string): boolean {
  if (tokenMatchScore(quote, chunkText) >= FUZZY_TOKEN_THRESHOLD) return true
  return splitSentences(chunkText).some(
    (sentence) => tokenMatchScore(quote, sentence) >= FUZZY_TOKEN_THRESHOLD,
  )
}

const VERBATIM_TOKEN_THRESHOLD = 0.85
const VERBATIM_SUBSTRING_RATIO = 0.6

const DATE_IN_STATEMENT =
  /\b(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b/i

/** True when a number fact statement redundantly repeats value/date info already in value/unit/period. */
export function isRedundantNumberStatement(
  statement: string,
  value: number,
  quote: string,
  period?: string,
): boolean {
  if (/\d/.test(statement)) return true

  const normalizedStatement = normalizeForMatch(statement)
  const valueForms = new Set<string>()
  valueForms.add(normalizeForMatch(String(value)))
  if (Number.isInteger(value)) {
    valueForms.add(normalizeForMatch(value.toLocaleString('en-US')))
  }

  for (const form of valueForms) {
    if (form.length >= 2 && normalizedStatement.includes(form)) return true
  }

  for (const match of quote.match(/[\d,]+(?:\.\d+)?/g) ?? []) {
    const compact = normalizeForMatch(match.replace(/,/g, ''))
    const formatted = normalizeForMatch(match)
    if (compact.length >= 2 && normalizedStatement.includes(compact)) return true
    if (formatted.length >= 2 && normalizedStatement.includes(formatted)) return true
  }

  if (period) {
    if (DATE_IN_STATEMENT.test(statement)) return true
    if (/\bas of\b/i.test(statement)) return true
    if (/\b(?:Q[1-4]|FY)\s*\d{4}\b/i.test(statement)) return true
  }

  return false
}

/** True when statement is too close to quote (verbatim copy, not distilled insight). */
export function isVerbatimStatement(statement: string, quote: string): boolean {
  const st = tokenize(statement)
  const qt = tokenize(quote)
  if (st.length < 4) return false

  const ns = normalizeForMatch(statement)
  const nq = normalizeForMatch(quote)
  if (!ns || !nq) return false
  if (ns === nq) return true
  if (nq.includes(ns) && ns.length / nq.length >= VERBATIM_SUBSTRING_RATIO) return true
  if (ns.includes(nq) && nq.length / ns.length >= VERBATIM_SUBSTRING_RATIO) return true
  if (tokenMatchScore(statement, quote) >= VERBATIM_TOKEN_THRESHOLD) return true
  if (qt.length >= st.length) {
    const prefixLen = Math.min(6, st.length)
    if (st.slice(0, prefixLen).every((t, i) => qt[i] === t)) return true
  }
  return false
}

/** True when quote appears in chunk text (exact, whitespace-normalized, or fuzzy). */
export function quoteFoundInText(quote: string, chunkText: string): boolean {
  if (!quote) return false
  if (chunkText.includes(quote)) return true
  const normalizedQuote = normalizeWhitespace(quote)
  if (!normalizedQuote) return false
  if (normalizeWhitespace(chunkText).includes(normalizedQuote)) return true
  return fuzzyQuoteMatch(quote, chunkText)
}

/** Expand dollar-amount sentence fragments to the full containing sentence in chunk text. */
export function expandFragmentQuote(quote: string, chunkText: string): string {
  const trimmed = quote.trim()
  if (!trimmed) return quote

  const startsWithAmount =
    isAmountFragmentStart(trimmed) || /^\$[\d,.]+\s+(?:billion|million|trillion)/i.test(trimmed)
  const hasSubject =
    /\b(?:was|were|is|are|had|have|total|amount|benefits|revenue|sales|income|debt|cash|provision|credit|expense|loss|share|stock)\b/i.test(
      trimmed.slice(0, 100),
    )

  if (!startsWithAmount || hasSubject) return quote

  const normalizedQuote = normalizeForMatch(trimmed)
  for (const sentence of splitSentences(chunkText)) {
    if (normalizeForMatch(sentence).includes(normalizedQuote)) return sentence.trim()
  }

  const amountMatch = trimmed.match(/\$[\d,.]+\s+(?:billion|million|trillion)/i)
  if (amountMatch) {
    const normalizedAmount = normalizeForMatch(amountMatch[0])
    for (const sentence of splitSentences(chunkText)) {
      if (
        normalizeForMatch(sentence).includes(normalizedAmount) &&
        /if recognized/i.test(sentence)
      ) {
        return sentence.trim()
      }
    }
  }

  return quote
}

function isPipeTableLine(line: string): boolean {
  const trimmed = line.trim()
  return trimmed.startsWith('|') && trimmed.includes('|', 1)
}

function isTableSeparatorLine(line: string): boolean {
  const trimmed = line.trim()
  if (!isPipeTableLine(trimmed)) return false
  return /^[\s|:-]+$/.test(trimmed.slice(1, -1)) && /-/.test(trimmed)
}

export function cleanSectionHeader(header: string): string {
  return header.replace(/^#{1,6}\s+/, '').replace(/^\*\*|\*\*$/g, '').trim()
}

/** Structured excerpt for LLM — section breadcrumb + body. */
export function formatChunkForExtraction(chunk: MarkdownChunk): string {
  const section = chunk.headerPath.map(cleanSectionHeader).filter(Boolean).join(' › ')
  const body = (chunk.embedText || chunk.text).trim().slice(0, 4000)
  if (section) return `SECTION: ${section}\n---\n${body}`
  return body
}

function lineMatchesStatement(line: string, statement: string): boolean {
  const normalizedLine = normalizeForMatch(line)
  const normalizedStatement = normalizeForMatch(statement)
  if (normalizedStatement && normalizedLine.includes(normalizedStatement)) return true

  const statementTokens = tokenize(statement).filter(
    (w) => w.length >= 3 && !STATEMENT_STOPWORDS.has(w),
  )
  if (statementTokens.length === 0) {
    return normalizedStatement.length > 0 && normalizedLine.includes(normalizedStatement)
  }

  const lineTokens = tokenize(line)
  const matched = statementTokens.filter((w) => wordFoundInQuote(w, lineTokens)).length
  return matched / statementTokens.length >= 0.6
}

function valuesNearEqual(a: number, b: number): boolean {
  const absB = Math.abs(b)
  if (absB < ZERO_EPSILON) return Math.abs(a) < ZERO_EPSILON
  return Math.abs(a - b) / absB < 1e-6 || Math.abs(a - b) < 0.01
}

const NUMERIC_LITERAL_RE = /(?:\$|\b)([\d,]+(?:\.\d+)?)\s*(trillion|billion|million|thousand)?/gi

function extractNumericValues(text: string): number[] {
  const values: number[] = []
  for (const match of text.matchAll(NUMERIC_LITERAL_RE)) {
    const coeff = Number.parseFloat(match[1].replace(/,/g, ''))
    if (!Number.isFinite(coeff)) continue
    const mag = match[2]?.toLowerCase()
    const mult = mag ? (MAGNITUDE_MULTIPLIERS[mag] ?? 1) : 1
    values.push(coeff * mult)
  }
  return values
}

/** True when text contains the expected numeric value (handles commas, $, scaled units). */
export function textContainsNumericValue(text: string, expected: number): boolean {
  for (const found of extractNumericValues(text)) {
    if (valuesNearEqual(found, expected)) return true
  }

  const absExpected = Math.abs(expected)
  const forms = [String(absExpected)]
  if (Number.isInteger(expected)) {
    forms.push(Math.abs(expected).toLocaleString('en-US'))
  } else {
    forms.push(absExpected.toFixed(1).replace(/\.0$/, ''))
  }
  const normalized = normalizeForMatch(text)
  for (const form of forms) {
    const nf = normalizeForMatch(form)
    if (nf.length >= 2 && normalized.includes(nf)) return true
  }
  return false
}

/** Expand label-only quotes to include the numeric value from chunk text (table rows, lines, sentences). */
export function expandNumericQuote(
  quote: string,
  statement: string,
  value: number,
  chunkText: string,
): string {
  if (/\d/.test(quote)) return quote

  for (const line of chunkText.split('\n')) {
    const trimmed = line.trim()
    if (!isPipeTableLine(trimmed)) continue
    if (/^[\s|:-]+$/.test(trimmed.replace(/\|/g, ''))) continue
    const cells = trimmed.split('|').map((c) => c.trim()).filter(Boolean)
    if (cells.length < 2) continue
    if (!lineMatchesStatement(cells[0], statement)) continue
    if (!textContainsNumericValue(trimmed, value)) continue
    return trimmed
  }

  const candidates: string[] = []
  for (const line of chunkText.split('\n')) {
    const trimmed = line.trim()
    if (!trimmed || isPipeTableLine(trimmed)) continue
    if (!lineMatchesStatement(trimmed, statement)) continue
    if (!textContainsNumericValue(trimmed, value)) continue
    candidates.push(trimmed)
  }
  for (const sentence of splitSentences(chunkText)) {
    const trimmed = sentence.trim()
    if (!lineMatchesStatement(trimmed, statement)) continue
    if (!textContainsNumericValue(trimmed, value)) continue
    candidates.push(trimmed)
  }

  const inChunk = candidates.filter((c) => chunkText.includes(c) || quoteFoundInText(c, chunkText))
  if (inChunk.length === 0) return quote
  return inChunk.sort((a, b) => a.length - b.length)[0]
}

const VAGUE_IMPACT_STATEMENT_RE = /^(?:effective tax rate|tax rate|rate)\s+impact$/i

/** True when statement is too vague to stand alone (e.g. "Effective tax rate impact"). */
export function isVagueFactStatement(statement: string, quote: string): boolean {
  const trimmed = statement.trim()
  if (!trimmed) return true
  if (VAGUE_IMPACT_STATEMENT_RE.test(trimmed)) return true
  if (
    isAmountFragmentStart(quote.trim()) &&
    !/\b(?:benefit|revenue|debt|tax|income|cash|asset|liabilit|provision|allowance|credit|expense|loss|gain|share|stock|dividend|buyback|sales|earnings|position|balance|reserve|obligation|payment|charge|fee|cost|fund|capital|equity|margin)\b/i.test(
      trimmed,
    )
  ) {
    return true
  }
  return false
}

/** Infer metric name from quote when LLM statement is vague. */
export function inferMetricFromQuote(quote: string): string | null {
  if (/gross unrecognized tax benefits/i.test(quote)) {
    if (/of which.*if recognized.*effective tax rate/i.test(quote)) {
      return 'Unrecognized tax benefits (effective tax rate impact portion)'
    }
    return 'Gross unrecognized tax benefits'
  }
  if (/repurchased.*shares/i.test(quote) && /million|billion/i.test(quote)) {
    return 'Common stock repurchased (shares)'
  }
  if (/shares of common stock.*(?:issued|outstanding)/i.test(quote)) {
    return 'Common stock shares issued and outstanding'
  }
  if (/for\s+\$\s*[\d,.]+\s+billion/i.test(quote) && /repurchas/i.test(quote)) {
    return 'Share repurchase program spend'
  }
  if (/lease liabilities/i.test(quote)) return 'Total lease liabilities'
  if (/treasury securities/i.test(quote)) return 'U.S. Treasury securities'
  if (/fair value/i.test(quote)) {
    const asset = quote.match(/(?:\|\s*)?([^|]+?)\s*\|[^|]*fair value/i)
    if (asset) return `${asset[1].trim()} (fair value)`
  }
  return null
}

/** First label cell from a pipe-table row that includes a numeric value. */
export function inferMetricFromTableRow(quote: string): string | null {
  for (const line of quote.split('\n')) {
    const trimmed = line.trim()
    if (!isPipeTableLine(trimmed) || isTableSeparatorLine(trimmed)) continue
    const cells = trimmed.split('|').map((c) => c.trim()).filter(Boolean)
    if (cells.length >= 2 && /\d/.test(cells.at(-1) ?? '')) {
      return cells[0].replace(/^\*\*|\*\*$/g, '').trim()
    }
  }
  const single = quote.trim()
  if (isPipeTableLine(single) && !isTableSeparatorLine(single)) {
    const cells = single.split('|').map((c) => c.trim()).filter(Boolean)
    if (cells.length >= 2 && /\d/.test(cells.at(-1) ?? '')) {
      return cells[0].replace(/^\*\*|\*\*$/g, '').trim()
    }
  }
  return null
}

export function inferMetricLabel(quote: string): string | null {
  return inferMetricFromTableRow(quote) ?? inferMetricFromQuote(quote)
}

/** Strip numeric/date clutter from a verbose statement to get a metric label. */
export function repairNumberStatement(statement: string, quote: string): string {
  const inferred = inferMetricLabel(quote)
  if (inferred) return inferred

  const metricPrefix = quote.match(
    /^([A-Za-z][^,.]{0,50}?)\s+(?:was|were|is|are|increased|decreased|totaled|reached|grew|fell|rose|declined|repurchased|authorized|recorded|recognized)/i,
  )
  if (metricPrefix) {
    const label = metricPrefix[1].trim()
    if (label.length >= 3 && label.length <= 80) return label
  }

  if (/\d/.test(statement)) {
    const cleaned = statement
      .replace(/\$[\d,.]+\s*(?:billion|million|trillion|thousand)?/gi, '')
      .replace(/[\d,]+(?:\.\d+)?\s*(?:billion|million|trillion|thousand)?/gi, '')
      .replace(/\bas of\b[^,.]+[,.]?/gi, '')
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/^[,.\s-]+|[,.\s-]+$/g, '')
    if (cleaned.length >= 3 && cleaned.length <= 80 && !/\b%\b/.test(cleaned)) return cleaned
  }

  return statement
}

/** Distill a text statement from a verbatim quote. */
export function repairTextStatement(statement: string, quote: string): string | null {
  if (isUnsupportedInference(statement, quote)) return null
  if (!isVerbatimStatement(statement, quote)) return statement
  let distilled = quote.trim()
  distilled = distilled.replace(/^The Company(?:'s)?\s+/i, '')
  distilled = distilled.replace(/^During\s+\d{4},\s+(?:the Company\s+)?/i, '')
  if (distilled.length >= 20 && distilled.length < quote.length * 0.92) return distilled
  return null
}

function enrichStatement(statement: string, quote: string): string {
  const metric = inferMetricLabel(quote)
  if (metric && isVagueFactStatement(statement, quote)) return metric
  if (VAGUE_IMPACT_STATEMENT_RE.test(statement.trim()) && /unrecognized tax benefits/i.test(quote)) {
    return 'Unrecognized tax benefits that would impact effective tax rate if recognized'
  }
  return statement
}

/** Upgrade text facts with clear quantified tax-benefit patterns to number facts. */
export function tryUpgradeToNumberFact(fact: ExtractedFact, quote: string): ExtractedFact {
  if (fact.kind === 'number') return fact

  const ofWhich = quote.match(
    /of which\s+\$\s*([\d,.]+)\s+(billion|million|trillion).*if recognized.*effective tax rate/i,
  )
  if (ofWhich) {
    const value = Number.parseFloat(ofWhich[1].replace(/,/g, ''))
    if (Number.isFinite(value) && !isRejectedZeroValue(value)) {
      return {
        kind: 'number',
        statement: 'Unrecognized tax benefits (effective tax rate impact portion)',
        value,
        unit: `USD ${ofWhich[2].toLowerCase()}s`,
        quote,
      }
    }
  }

  const gross = quote.match(
    /gross unrecognized tax benefits was\s+\$\s*([\d,.]+)\s+(billion|million|trillion)/i,
  )
  if (gross && !/of which/i.test(quote)) {
    const value = Number.parseFloat(gross[1].replace(/,/g, ''))
    if (Number.isFinite(value) && !isRejectedZeroValue(value)) {
      return {
        kind: 'number',
        statement: 'Gross unrecognized tax benefits',
        value,
        unit: `USD ${gross[2].toLowerCase()}s`,
        quote,
      }
    }
  }

  return fact
}

/** Resolve a quote substring from chunk text using exact or fuzzy matching. */
export function resolveQuote(
  statement: string,
  quote: string | undefined,
  chunkText: string,
): string | null {
  const expandedQuote = quote?.trim() ? expandFragmentQuote(quote.trim(), chunkText) : undefined
  const probes = [expandedQuote, quote?.trim(), statement.trim()].filter(Boolean) as string[]
  for (const probe of probes) {
    if (chunkText.includes(probe)) return probe
    const normalizedProbe = normalizeWhitespace(probe)
    const normalizedChunk = normalizeWhitespace(chunkText)
    if (normalizedProbe && normalizedChunk.includes(normalizedProbe)) {
      for (const sentence of splitSentences(chunkText)) {
        if (normalizeWhitespace(sentence).includes(normalizedProbe)) return sentence.trim()
      }
    }
    for (const sentence of splitSentences(chunkText)) {
      if (quoteFoundInText(probe, sentence)) return sentence.trim()
    }
    if (fuzzyQuoteMatch(probe, chunkText)) {
      let best: { text: string; score: number } | null = null
      for (const sentence of splitSentences(chunkText)) {
        const score = tokenMatchScore(probe, sentence)
        if (score >= FUZZY_TOKEN_THRESHOLD && (!best || score > best.score)) {
          best = { text: sentence.trim(), score }
        }
      }
      if (best) return best.text
    }
  }
  return null
}

function readNumericValue(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw
  if (typeof raw === 'string') {
    const n = Number.parseFloat(raw.replace(/,/g, ''))
    if (Number.isFinite(n)) return n
  }
  return null
}

const MAGNITUDE_MULTIPLIERS: Record<string, number> = {
  trillion: 1e12,
  billion: 1e9,
  million: 1e6,
  thousand: 1e3,
}

/** Parse a quantified metric from quote text (handles "$ 89.3 billion", "402 million shares", etc.). */
export function parseQuantifiedMetric(text: string): { value: number; unit: string } | null {
  const sharesMatch = text.match(
    /\b([\d,]+(?:\.\d+)?)\s*(trillion|billion|million|thousand)?\s*shares?\b/i,
  )
  if (sharesMatch) {
    const coeff = Number.parseFloat(sharesMatch[1].replace(/,/g, ''))
    if (!Number.isFinite(coeff)) return null
    const mag = sharesMatch[2]?.toLowerCase()
    const mult = mag ? (MAGNITUDE_MULTIPLIERS[mag] ?? 1) : 1
    return { value: coeff * mult, unit: 'shares' }
  }

  const currencyMatch = text.match(/\$\s*([\d,]+(?:\.\d+)?)\s*(trillion|billion|million|thousand)?/i)
  if (currencyMatch) {
    const coeff = Number.parseFloat(currencyMatch[1].replace(/,/g, ''))
    if (!Number.isFinite(coeff)) return null
    const mag = currencyMatch[2]?.toLowerCase()
    if (mag) return { value: coeff, unit: `USD ${mag}s` }
    return { value: coeff, unit: 'USD' }
  }

  const pctMatch = text.match(/\b([\d,]+(?:\.\d+)?)\s*%/)
  if (pctMatch) {
    const coeff = Number.parseFloat(pctMatch[1].replace(/,/g, ''))
    if (!Number.isFinite(coeff)) return null
    return { value: coeff, unit: 'percent' }
  }

  const magMatch = text.match(/\b([\d,]+(?:\.\d+)?)\s*(trillion|billion|million)\b/i)
  if (magMatch) {
    const coeff = Number.parseFloat(magMatch[1].replace(/,/g, ''))
    if (!Number.isFinite(coeff)) return null
    return { value: coeff, unit: `USD ${magMatch[2].toLowerCase()}s` }
  }

  return null
}

function inferNumericValue(text: string): number | null {
  return parseQuantifiedMetric(text)?.value ?? null
}

function resolveNumericValueAndUnit(
  rawValue: unknown,
  rawUnit: string | undefined,
  quote: string,
): { value: number; unit: string } | null {
  const parsed = parseQuantifiedMetric(quote)
  const llmValue = readNumericValue(rawValue)
  const inferredUnit = inferUnit(quote)
  let unit = rawUnit?.trim()
  if (!unit) {
    if (parsed?.unit === 'shares' || parsed?.unit === 'percent') {
      unit = parsed.unit
    } else if (/USD (billions|millions|trillions)/i.test(inferredUnit)) {
      unit = inferredUnit
    } else {
      unit = parsed?.unit || inferredUnit
    }
  }

  if (llmValue == null) return parsed

  const magMatch = quote.match(/\b(trillion|billion|million|thousand)\b/i)
  if (/USD (billions|millions|trillions)/i.test(unit)) {
    return { value: llmValue, unit }
  }
  if (magMatch && (unit === 'shares' || unit === 'USD')) {
    const mult = MAGNITUDE_MULTIPLIERS[magMatch[1].toLowerCase()]
    if (mult && Math.abs(llmValue) < mult * 0.001) {
      return { value: llmValue * mult, unit }
    }
  }
  if (parsed && llmValue === parsed.value) {
    return { value: llmValue, unit }
  }
  return { value: llmValue, unit }
}

const ZERO_EPSILON = 1e-12

/** True when quote contains a $ or plain number matching the fact's currency amount (ignores % change columns). */
export function quoteContainsMatchingCurrencyValue(quote: string, value: number, unit: string): boolean {
  for (const m of quote.matchAll(/\$\s*([\d,]+(?:\.\d+)?)/g)) {
    const qVal = Number.parseFloat(m[1].replace(/,/g, ''))
    if (!Number.isFinite(qVal)) continue
    if (Math.abs(qVal - value) < 0.01) return true
    if (/million/i.test(unit) && Math.abs(qVal - value) < 1) return true
  }
  for (const m of quote.matchAll(/(?<![\d.])([\d,]+(?:\.\d+)?)(?![\d.%])/g)) {
    const qVal = Number.parseFloat(m[1].replace(/,/g, ''))
    if (!Number.isFinite(qVal) || qVal < 100) continue
    if (Math.abs(qVal - value) < 0.01) return true
  }
  return false
}

/** Reject or fix unit/value type mismatches (e.g. 7% labeled as USD millions). */
export function isUnitTypeMismatch(statement: string, value: number, unit: string, quote: string): boolean {
  const stmt = statement.toLowerCase()
  const u = unit.toLowerCase()
  if (/%/.test(quote) && /usd|dollar|million|billion/i.test(u)) {
    if (quoteContainsMatchingCurrencyValue(quote, value, u)) return false
    return true
  }
  if (/percent/i.test(stmt) && /usd|dollar|million|billion/i.test(u)) return true
  if (u === 'percent' && /\$|usd|million|billion/i.test(quote) && !/%/.test(quote)) return true
  if (u === 'percent' && value > 100 && !/%/.test(quote)) return true
  if (/weighted-average.*shares|shares outstanding|effect of dilutive share|number of rsus/i.test(stmt)) {
    if (/usd|dollar|million|billion/i.test(u) && !u.startsWith('shares')) return true
  }
  if (/earnings per share|per share|per rsu/i.test(stmt) && /million|billion/i.test(u) && !/per share/i.test(u)) {
    return true
  }
  if (/share repurchase program (authorization|utilization)/i.test(stmt) && u.startsWith('shares')) return true
  return false
}

/** True when a numeric fact value should be rejected (zero or near-zero). */
export function isRejectedZeroValue(value: number): boolean {
  return Math.abs(value) < ZERO_EPSILON
}

function inferUnit(text: string): string {
  if (/%/.test(text) || /\bpercent\b/i.test(text)) return 'percent'
  if (/\bshares?\b/i.test(text)) return 'shares'
  if (/\$\s*[\d,]+(?:\.\d+)?\s*trillion/i.test(text)) return 'USD trillions'
  if (/\$\s*[\d,]+(?:\.\d+)?\s*billion/i.test(text)) return 'USD billions'
  if (/\$\s*[\d,]+(?:\.\d+)?\s*million/i.test(text)) return 'USD millions'
  if (/billion/i.test(text)) return 'USD billions'
  if (/million/i.test(text)) return 'USD millions'
  if (/trillion/i.test(text)) return 'USD trillions'
  if (/\$/.test(text)) return 'USD'
  return 'units'
}

export function getOllamaBaseUrl(): string {
  return process.env.OLLAMA_BASE_URL?.trim().replace(/\/$/, '') || DEFAULT_OLLAMA_BASE_URL
}

function getModel(): string {
  return process.env.FACT_EXTRACT_MODEL?.trim() || DEFAULT_MODEL
}

/** Parallel Ollama batch requests per filing (env FACT_EXTRACT_CONCURRENCY, default 4). */
export function getFactExtractConcurrency(): number {
  const raw = process.env.FACT_EXTRACT_CONCURRENCY?.trim()
  if (!raw) return DEFAULT_CONCURRENCY
  const n = Number.parseInt(raw, 10)
  if (!Number.isFinite(n) || n < 1) return DEFAULT_CONCURRENCY
  return Math.min(n, MAX_CONCURRENCY)
}

/** Chunks per Ollama request (env FACT_EXTRACT_BATCH_SIZE, default 1). */
export function getFactExtractBatchSize(): number {
  const raw = process.env.FACT_EXTRACT_BATCH_SIZE?.trim()
  if (!raw) return DEFAULT_BATCH_SIZE
  const n = Number.parseInt(raw, 10)
  if (!Number.isFinite(n) || n < 1) return DEFAULT_BATCH_SIZE
  return Math.min(n, MAX_BATCH_SIZE)
}

function chatCompletionsUrl(): string {
  return `${getOllamaBaseUrl()}/v1/chat/completions`
}

export function ollamaSetupError(model: string, detail?: string): string {
  const base = `Start Ollama: ollama serve && ollama pull ${model}`
  return detail ? `${base} (${detail})` : base
}

function stripJsonFence(raw: string): string {
  const trimmed = raw.trim()
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)```$/i)
  return fenced ? fenced[1].trim() : trimmed
}

/** Reject procedural/navigational text the model may still emit. */
export function isProceduralFact(statement: string, quote: string): boolean {
  const text = `${statement} ${quote}`.toLowerCase()
  const patterns = [
    /\bsee (note|item|section|part|exhibit)\s+\d+/,
    /\bsee the definitions of\b/,
    /\bincorporated by reference\b/,
    /\btable of contents\b/,
    /\brefer to (the )?(notes|exhibits|schedules|proxy statement)\b/,
    /\bpursuant to (section|rule)\s+\d+/,
    /\bas (discussed|described|noted) (in|above|below|elsewhere)\b/,
    /\bfor (more|additional|further) information\b/,
    /\bincluded (herein|hereby|by reference)\b/,
    /\bforward[- ]looking statements\b/,
    /\bsignature(s)? (page|block|s)\b/,
    /\bhereby certify\b/,
    /\bindicate by check mark\b/,
    /\bcheck mark whether\b/,
    /\blarge accelerated filer\b/,
    /\baccelerated filer\b/,
    /\bnon[- ]accelerated filer\b/,
    /\bsmaller reporting company\b/,
    /\bemerging growth company\b/,
    /\bregistrant is a (large )?accelerated filer\b/,
    /\bdefinitions of ["']?(large )?accelerated filer\b/,
  ]
  return patterns.some((re) => re.test(text))
}

/** Reject text facts that are questions or form instructions. */
export function isInstructionalTextFact(statement: string): boolean {
  const trimmed = statement.trim()
  if (!trimmed) return false
  if (trimmed.endsWith('?')) return true
  return /^(indicate|see|refer to)\b/i.test(trimmed)
}

const INTERPRETIVE_TERMS = [
  'market share',
  'strong position',
  'competitive advantage',
  'market leader',
  'industry leader',
  'market leadership',
  'market dominance',
  'dominance',
  'dominant',
  'leading',
  'leader',
  'leadership',
  'top player',
  'number one',
]

const STATEMENT_STOPWORDS = new Set([
  'a',
  'an',
  'the',
  'and',
  'or',
  'but',
  'in',
  'on',
  'at',
  'to',
  'for',
  'of',
  'with',
  'by',
  'from',
  'as',
  'is',
  'was',
  'are',
  'were',
  'be',
  'been',
  'being',
  'have',
  'has',
  'had',
  'do',
  'does',
  'did',
  'will',
  'would',
  'could',
  'should',
  'may',
  'might',
  'must',
  'shall',
  'can',
  'not',
  'no',
  'nor',
  'so',
  'yet',
  'both',
  'that',
  'this',
  'these',
  'those',
  'it',
  'its',
  'they',
  'them',
  'their',
  'we',
  'our',
  'company',
  'companies',
  'primarily',
  'mainly',
  'mostly',
  'including',
  'across',
])

function wordFoundInQuote(word: string, quoteTokens: string[]): boolean {
  if (quoteTokens.includes(word)) return true
  for (const qt of quoteTokens) {
    const minLen = Math.min(word.length, qt.length)
    if (minLen >= 4 && (qt.startsWith(word) || word.startsWith(qt))) return true
  }
  return false
}

/** Reject text facts whose statement infers conclusions not supported by the quote. */
export function isUnsupportedInference(statement: string, quote: string): boolean {
  const ns = normalizeForMatch(statement)
  const nq = normalizeForMatch(quote)
  if (!ns || !nq) return false

  for (const term of INTERPRETIVE_TERMS) {
    if (ns.includes(term) && !nq.includes(term)) return true
  }

  const quoteTokens = tokenize(quote)
  const significantWords = tokenize(statement).filter(
    (w) => w.length >= 4 && !STATEMENT_STOPWORDS.has(w),
  )
  if (significantWords.length === 0) return false

  const matched = significantWords.filter((w) => wordFoundInQuote(w, quoteTokens)).length
  return matched / significantWords.length < 0.5
}

function readKind(obj: Record<string, unknown>): 'number' | 'text' | null {
  const kind = obj.kind ?? obj.type
  if (kind === 'number' || kind === 'text') return kind
  if (kind != null && kind !== '') return null
  if (readNumericValue(obj.value) != null || inferNumericValue(String(obj.statement ?? '')) != null) {
    return 'number'
  }
  return 'text'
}

type ValidateFactResult =
  | { fact: ExtractedFact; reason?: undefined }
  | {
      fact: null
      reason:
        | 'invalid'
        | 'invalid_period'
        | 'quote'
        | 'procedural'
        | 'verbatim'
        | 'inference'
    }

/** Split a misclassified text fact into number facts when quote has quantified metrics. */
export function splitQuantifiedMetricsFromQuote(
  quote: string,
  period?: string,
): Record<string, unknown>[] {
  const facts: Record<string, unknown>[] = []
  const periodField = period ? { period } : {}

  const shareSnippet = quote.match(/repurchased\s+[\d,.]+\s+(?:million|billion|trillion)?\s*shares[^.]*(?:\.|$)?/i)
  if (shareSnippet) {
    facts.push({
      kind: 'number',
      statement: 'Common stock repurchased (shares)',
      quote: shareSnippet[0].trim(),
      ...periodField,
    })
  }

  const spendSnippet = quote.match(/for\s+\$\s*[\d,.]+\s+(?:billion|million|trillion)/i)
  if (spendSnippet) {
    facts.push({
      kind: 'number',
      statement: 'Share repurchase program spend',
      quote: spendSnippet[0].trim(),
      ...periodField,
    })
  }

  for (const line of quote.split('\n')) {
    const trimmed = line.trim()
    if (!isPipeTableLine(trimmed) || isTableSeparatorLine(trimmed)) continue
    const cells = trimmed.split('|').map((c) => c.trim()).filter(Boolean)
    if (cells.length >= 2 && /\d/.test(cells.at(-1) ?? '')) {
      facts.push({
        kind: 'number',
        statement: cells[0].replace(/^\*\*|\*\*$/g, '').trim(),
        quote: trimmed,
        ...periodField,
      })
    }
  }

  return facts
}

/** True when a text fact statement embeds quantified metrics (should be kind=number). */
export function isMisclassifiedNumericTextFact(statement: string): boolean {
  if (/\$[\d,.]+|[\d,.]+\s*(?:billion|million|trillion|thousand)\b|[\d,.]+\s*shares?\b/i.test(statement)) {
    return true
  }
  return /\d+\s*[MBK]\b|\$[\d,.]+[MBK]\b/i.test(statement)
}

function validateFact(raw: unknown, chunkText: string): ValidateFactResult {
  if (!raw || typeof raw !== 'object') return { fact: null, reason: 'invalid' }
  const obj = raw as Record<string, unknown>
  if (typeof obj.statement !== 'string' || !obj.statement.trim()) {
    return { fact: null, reason: 'invalid' }
  }

  const rawQuote = typeof obj.quote === 'string' ? obj.quote.trim() : ''
  let quote = resolveQuote(obj.statement.trim(), rawQuote || undefined, chunkText)
  if (!quote) return { fact: null, reason: 'quote' }
  quote = expandFragmentQuote(quote, chunkText)

  let statement = enrichStatement(obj.statement.trim(), quote)
  if (isVagueFactStatement(statement, quote)) {
    const repaired = inferMetricLabel(quote)
    if (repaired) statement = repaired
    else if (isVagueFactStatement(statement, quote)) return { fact: null, reason: 'invalid' }
  }

  let kind = readKind(obj)

  if (kind === 'number' || readNumericValue(obj.value) != null) {
    kind = 'number'
    if (isVerbatimStatement(statement, quote)) {
      const repaired = repairNumberStatement(statement, quote)
      if (!isVerbatimStatement(repaired, quote)) statement = repaired
      else return { fact: null, reason: 'verbatim' }
    }
  } else if (isVerbatimStatement(statement, quote)) {
    const repaired = repairTextStatement(statement, quote)
    if (repaired) statement = repaired
    else return { fact: null, reason: 'verbatim' }
  }

  if (kind === 'text') {
    const upgraded = tryUpgradeToNumberFact({ kind: 'text', statement, quote }, quote)
    if (upgraded.kind === 'number') {
      kind = 'number'
      statement = upgraded.statement
      quote = upgraded.quote
      obj.value = upgraded.value
      obj.unit = upgraded.unit
    }
  }

  if (kind === 'number') {
    const resolved = resolveNumericValueAndUnit(obj.value, typeof obj.unit === 'string' ? obj.unit : undefined, quote)
    if (!resolved) return { fact: null, reason: 'invalid' }
    const { value, unit } = resolved
    if (isRejectedZeroValue(value)) return { fact: null, reason: 'invalid' }
    if (isUnitTypeMismatch(statement, value, unit, quote)) return { fact: null, reason: 'invalid' }
    quote = expandNumericQuote(quote, statement, value, chunkText)
    const rawPeriod =
      typeof obj.period === 'string' && obj.period.trim() ? obj.period.trim() : undefined
    if (rawPeriod && !isValidFactPeriod(rawPeriod)) {
      return { fact: null, reason: 'invalid_period' }
    }
    const period = rawPeriod ? canonicalFactPeriod(rawPeriod) ?? undefined : undefined
    if (isRedundantNumberStatement(statement, value, quote, period)) {
      return { fact: null, reason: 'invalid' }
    }
    const fact: ExtractedFact = {
      kind: 'number',
      statement,
      value,
      unit,
      period,
      quote,
    }
    if (isProceduralFact(fact.statement, fact.quote)) {
      return { fact: null, reason: 'procedural' }
    }
    return { fact }
  }

  if (kind === 'text') {
    const fact: ExtractedFact = { kind: 'text', statement, quote }
    if (isMisclassifiedNumericTextFact(fact.statement)) {
      return { fact: null, reason: 'invalid' }
    }
    if (isProceduralFact(fact.statement, fact.quote)) {
      return { fact: null, reason: 'procedural' }
    }
    if (isInstructionalTextFact(fact.statement)) {
      return { fact: null, reason: 'procedural' }
    }
    if (isUnsupportedInference(fact.statement, fact.quote)) {
      return { fact: null, reason: 'inference' }
    }
    return { fact }
  }

  return { fact: null, reason: 'invalid' }
}

function emptyStats(): FactExtractionStats {
  return {
    extracted: 0,
    rejectedQuote: 0,
    rejectedInvalid: 0,
    rejectedPeriod: 0,
    rejectedProcedural: 0,
    rejectedVerbatim: 0,
    rejectedInference: 0,
    llmEmpty: 0,
    skippedVague: 0,
  }
}

function logRejectedFacts(stats: FactExtractionStats): void {
  const {
    rejectedQuote,
    rejectedInvalid,
    rejectedPeriod,
    rejectedProcedural,
    rejectedVerbatim,
    rejectedInference,
    llmEmpty,
  } = stats
  if (
    rejectedQuote +
      rejectedInvalid +
      rejectedPeriod +
      rejectedProcedural +
      rejectedVerbatim +
      rejectedInference +
      llmEmpty <=
    0
  ) {
    return
  }
  const parts: string[] = []
  if (stats.extracted > 0) parts.push(`${stats.extracted} accepted`)
  if (rejectedQuote > 0) parts.push(`${rejectedQuote} quote mismatch`)
  if (rejectedVerbatim > 0) parts.push(`${rejectedVerbatim} verbatim statement`)
  if (rejectedInference > 0) parts.push(`${rejectedInference} unsupported inference`)
  if (rejectedPeriod > 0) parts.push(`${rejectedPeriod} invalid period`)
  if (rejectedInvalid > 0) parts.push(`${rejectedInvalid} invalid schema`)
  if (rejectedProcedural > 0) parts.push(`${rejectedProcedural} procedural`)
  if (llmEmpty > 0) parts.push(`${llmEmpty} llm empty`)
  if (stats.skippedVague > 0) parts.push(`${stats.skippedVague} skipped vague`)
  console.log(`chunk-facts: ${parts.join(', ')}`)
}

function expandRawFacts(item: unknown, chunkText: string): unknown[] {
  if (!item || typeof item !== 'object') return [item]
  const obj = item as Record<string, unknown>
  const stmt = typeof obj.statement === 'string' ? obj.statement : ''
  const quote = typeof obj.quote === 'string' ? obj.quote : chunkText
  const period = typeof obj.period === 'string' ? obj.period : undefined
  if ((obj.kind === 'text' || obj.kind == null) && isMisclassifiedNumericTextFact(stmt)) {
    const split = splitQuantifiedMetricsFromQuote(quote, period)
    if (split.length > 0) return split
  }
  return [item]
}

function collectValidatedFacts(
  factsRaw: unknown[],
  chunkText: string,
  stats?: FactExtractionStats,
): ExtractedFact[] {
  const tally = stats ?? emptyStats()
  if (factsRaw.length === 0) tally.llmEmpty++
  const facts: ExtractedFact[] = []
  for (const item of factsRaw) {
    for (const candidate of expandRawFacts(item, chunkText)) {
      const result = validateFact(candidate, chunkText)
      if (!result.fact) {
        if (result.reason === 'quote') tally.rejectedQuote++
        else if (result.reason === 'verbatim') tally.rejectedVerbatim++
        else if (result.reason === 'inference') tally.rejectedInference++
        else if (result.reason === 'procedural') tally.rejectedProcedural++
        else if (result.reason === 'invalid_period') tally.rejectedPeriod++
        else tally.rejectedInvalid++
        continue
      }
      facts.push(result.fact)
      tally.extracted++
    }
  }
  logRejectedFacts(tally)
  return facts
}

/** Parse LLM JSON output into validated facts (no live API). */
export function parseFactsResponse(
  raw: string,
  chunkText: string,
  stats?: FactExtractionStats,
): ExtractedFact[] {
  const jsonText = stripJsonFence(raw)
  let parsed: unknown
  try {
    parsed = JSON.parse(jsonText)
  } catch {
    if (stats) stats.rejectedInvalid++
    return []
  }

  const factsRaw =
    parsed && typeof parsed === 'object' && Array.isArray((parsed as { facts?: unknown }).facts)
      ? (parsed as { facts: unknown[] }).facts
      : []

  return collectValidatedFacts(factsRaw, chunkText, stats)
}

/** Parse batched LLM JSON keyed by chunk index (no live API). */
export function parseBatchFactsResponse(
  raw: string,
  chunks: MarkdownChunk[],
  stats?: FactExtractionStats,
): Map<number, ExtractedFact[]> {
  const jsonText = stripJsonFence(raw)
  let parsed: unknown
  try {
    parsed = JSON.parse(jsonText)
  } catch {
    if (stats) stats.rejectedInvalid++
    return new Map()
  }

  const chunkTexts = new Map(
    chunks.map((chunk) => [chunk.index, chunk.embedText || chunk.text]),
  )
  const chunksRaw =
    parsed && typeof parsed === 'object' && Array.isArray((parsed as { chunks?: unknown }).chunks)
      ? (parsed as { chunks: unknown[] }).chunks
      : []

  const result = new Map<number, ExtractedFact[]>()
  for (const item of chunksRaw) {
    if (!item || typeof item !== 'object') continue
    const obj = item as Record<string, unknown>
    const index = obj.index
    if (typeof index !== 'number' || !Number.isInteger(index)) continue
    const chunkText = chunkTexts.get(index)
    if (!chunkText) continue
    const factsRaw = Array.isArray(obj.facts) ? obj.facts : []
    result.set(index, collectValidatedFacts(factsRaw, chunkText, stats))
  }
  return result
}

async function checkOllama(model: string): Promise<string | null> {
  try {
    const res = await fetch(`${getOllamaBaseUrl()}/api/tags`, {
      signal: AbortSignal.timeout(3000),
    })
    if (!res.ok) return ollamaSetupError(model, `HTTP ${res.status}`)

    const data = (await res.json()) as { models?: Array<{ name: string }> }
    const names = data.models?.map((m) => m.name) ?? []
    const hasModel = names.some((name) => name === model || name.startsWith(`${model}:`))
    if (names.length > 0 && !hasModel) {
      return ollamaSetupError(model, 'model not installed')
    }
    return null
  } catch {
    return ollamaSetupError(model)
  }
}

/** Call local Ollama for structured fact extraction (mock fetch in tests). */
export async function callLlmExtract(
  text: string,
  model: string,
  stats?: FactExtractionStats,
): Promise<ExtractedFact[]> {
  const res = await fetch(chatCompletionsUrl(), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model,
      temperature: 0,
      format: 'json',
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: `${USER_PROMPT}\n\n${text.slice(0, 4000)}` },
      ],
    }),
  })

  if (!res.ok) {
    const body = await res.text()
    if (res.status === 404 || /not found/i.test(body)) {
      throw new Error(ollamaSetupError(model, 'model not found'))
    }
    throw new Error(`Ollama ${res.status}: ${body.slice(0, 200)}`)
  }

  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>
  }
  const content = data.choices?.[0]?.message?.content ?? ''
  return parseFactsResponse(content, text, stats)
}

function formatBatchUserContent(chunks: MarkdownChunk[]): string {
  return chunks
    .map((chunk) => `[CHUNK ${chunk.index}]\n${formatChunkForExtraction(chunk)}`)
    .join('\n\n---\n\n')
}

/** Call local Ollama for batched fact extraction (mock fetch in tests). */
export async function callLlmExtractBatch(
  chunks: MarkdownChunk[],
  model: string,
  stats?: FactExtractionStats,
): Promise<Map<number, ExtractedFact[]>> {
  if (chunks.length === 0) return new Map()
  if (chunks.length === 1) {
    const chunk = chunks[0]
    const facts = await callLlmExtract(formatChunkForExtraction(chunk), model, stats)
    return new Map([[chunk.index, facts]])
  }

  const res = await fetch(chatCompletionsUrl(), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model,
      temperature: 0,
      format: 'json',
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: BATCH_SYSTEM_PROMPT },
        {
          role: 'user',
          content: `${BATCH_USER_PROMPT}\n\n${formatBatchUserContent(chunks)}`,
        },
      ],
    }),
  })

  if (!res.ok) {
    const body = await res.text()
    if (res.status === 404 || /not found/i.test(body)) {
      throw new Error(ollamaSetupError(model, 'model not found'))
    }
    throw new Error(`Ollama ${res.status}: ${body.slice(0, 200)}`)
  }

  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>
  }
  const content = data.choices?.[0]?.message?.content ?? ''
  return parseBatchFactsResponse(content, chunks, stats)
}

function chunkBatch<T>(items: T[], size: number): T[][] {
  const batches: T[][] = []
  for (let i = 0; i < items.length; i += size) {
    batches.push(items.slice(i, i + size))
  }
  return batches
}

function readCache(cachePath: string): FilingChunkFacts | null {
  if (!fs.existsSync(cachePath)) return null
  try {
    return JSON.parse(fs.readFileSync(cachePath, 'utf8')) as FilingChunkFacts
  } catch {
    return null
  }
}

/** Reuse cached entries when textHash matches; return placeholders for pending chunks. */
export function mergeCachedEntries(
  cached: FilingChunkFacts | null,
  chunks: MarkdownChunk[],
): { entries: ChunkFactsEntry[]; pending: MarkdownChunk[]; cachedCount: number } {
  const cachedByIndex = new Map(cached?.chunks.map((entry) => [entry.index, entry]) ?? [])
  const entries: ChunkFactsEntry[] = []
  const pending: MarkdownChunk[] = []
  let cachedCount = 0

  for (const chunk of chunks) {
    const textHash = hashChunkText(chunk.text)
    const hit = cachedByIndex.get(chunk.index)
    if (hit && hit.textHash === textHash && !hit.error && (hit.extracted || hit.facts.length > 0)) {
      entries.push(hit)
      cachedCount++
      continue
    }
    pending.push(chunk)
    entries.push({ index: chunk.index, textHash, facts: [] })
  }

  return { entries, pending, cachedCount }
}

function writeCache(cachePath: string, payload: FilingChunkFacts): void {
  fs.mkdirSync(path.dirname(cachePath), { recursive: true })
  fs.writeFileSync(cachePath, JSON.stringify(payload))
}


async function mapPool<T, R>(
  items: T[],
  limit: number,
  fn: (item: T, i: number) => Promise<R>,
): Promise<R[]> {
  const results: R[] = new Array(items.length)
  let next = 0

  async function worker() {
    while (next < items.length) {
      const i = next++
      results[i] = await fn(items[i], i)
    }
  }

  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, () => worker()),
  )
  return results
}

async function extractPendingChunks(
  accession: string,
  filename: string,
  model: string,
  chunks: MarkdownChunk[],
  entries: ChunkFactsEntry[],
  pending: MarkdownChunk[],
  cachePath: string,
  jobKey: string,
): Promise<FilingChunkFacts> {
  const batchSize = getFactExtractBatchSize()
  const concurrency = getFactExtractConcurrency()
  const entryByIndex = new Map(entries.map((entry) => [entry.index, entry]))
  let completed = chunks.length - pending.length
  const stats = emptyStats()

  const toExtract: MarkdownChunk[] = []
  for (const chunk of pending) {
    if (isChunkTooVagueForExtraction(chunk)) {
      const textHash = hashChunkText(chunk.text)
      entryByIndex.set(chunk.index, {
        index: chunk.index,
        textHash,
        facts: [],
        extracted: true,
      })
      stats.skippedVague++
      completed++
      continue
    }
    toExtract.push(chunk)
  }

  const batches = chunkBatch(toExtract, batchSize)

  const sortedEntries = (): ChunkFactsEntry[] =>
    [...entryByIndex.values()].sort((a, b) => a.index - b.index)

  extractionProgress.set(jobKey, { completed, total: chunks.length })

  const basePayload = (): FilingChunkFacts => ({
    accession,
    filename,
    model,
    configured: true,
    chunks: sortedEntries(),
    cached: completed === chunks.length,
    extracting: completed < chunks.length,
    progress: { completed, total: chunks.length },
    stats: { ...stats },
  })

  if (pending.length > 0) {
    writeCache(cachePath, basePayload())
  }

  if (toExtract.length === 0) {
    const payload: FilingChunkFacts = {
      accession,
      filename,
      model,
      configured: true,
      chunks: sortedEntries(),
      cached: true,
      extracting: false,
      progress: { completed: chunks.length, total: chunks.length },
      stats: { ...stats },
    }
    writeCache(cachePath, payload)
    extractionProgress.delete(jobKey)
    return payload
  }

  await mapPool(batches, concurrency, async (batch) => {
    try {
      if (batch.length === 1) {
        const chunk = batch[0]
        let facts = await callLlmExtract(formatChunkForExtraction(chunk), model, stats)
        facts = supplementChunkFacts(chunk, facts) as ExtractedFact[]
        const textHash = hashChunkText(chunk.text)
        entryByIndex.set(chunk.index, {
          index: chunk.index,
          textHash,
          facts,
          extracted: true,
        })
      } else {
        const factsByIndex = await callLlmExtractBatch(batch, model, stats)
        for (const chunk of batch) {
          const textHash = hashChunkText(chunk.text)
          let facts = factsByIndex.get(chunk.index) ?? []
          facts = supplementChunkFacts(chunk, facts) as ExtractedFact[]
          entryByIndex.set(chunk.index, {
            index: chunk.index,
            textHash,
            facts,
            extracted: true,
          })
        }
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      console.warn(`chunk-facts: batch failed (${filename}):`, message)
      for (const chunk of batch) {
        const textHash = hashChunkText(chunk.text)
        entryByIndex.set(chunk.index, {
          index: chunk.index,
          textHash,
          facts: [],
          extracted: true,
          error: message,
        })
      }
    }

    completed += batch.length
    extractionProgress.set(jobKey, { completed, total: chunks.length })
    if (chunks.length > 1) {
      console.log(`chunk-facts: ${completed}/${chunks.length} (${filename})`)
    }
    writeCache(cachePath, basePayload())
  })

  const payload: FilingChunkFacts = {
    accession,
    filename,
    model,
    configured: true,
    chunks: sortedEntries(),
    cached: true,
    extracting: false,
    progress: { completed: chunks.length, total: chunks.length },
    stats: { ...stats },
  }
  writeCache(cachePath, payload)
  extractionProgress.delete(jobKey)
  return payload
}

function startBackgroundExtraction(
  accession: string,
  filename: string,
  model: string,
  chunks: MarkdownChunk[],
  entries: ChunkFactsEntry[],
  pending: MarkdownChunk[],
  cachePath: string,
  jobKey: string,
): Promise<FilingChunkFacts> {
  const existing = activeExtractions.get(jobKey)
  if (existing) return existing

  const job = extractPendingChunks(
    accession,
    filename,
    model,
    chunks,
    entries,
    pending,
    cachePath,
    jobKey,
  ).finally(() => {
    activeExtractions.delete(jobKey)
  })

  activeExtractions.set(jobKey, job)
  return job
}

export async function getFilingChunkFacts(
  cik: string,
  accession: string,
  filename: string,
  options: GetFilingChunkFactsOptions = {},
): Promise<FilingChunkFacts> {
  const wait = options.wait !== false
  const model = getModel()
  const { chunks } = await getFilingMarkdownChunks(cik, accession, filename)
  const cachePath = factsCachePath(cik, accession, filename)
  const jobKey = extractionJobKey(cik, accession, filename)

  const setupError = await checkOllama(model)
  if (setupError) {
    return {
      accession,
      filename,
      model,
      configured: false,
      chunks: [],
      cached: false,
      error: setupError,
    }
  }

  const cached = readCache(cachePath)
  const { entries, pending, cachedCount } = mergeCachedEntries(cached, chunks)

  if (pending.length === 0) {
    extractionProgress.delete(jobKey)
    return {
      accession,
      filename,
      model,
      configured: true,
      chunks: entries,
      cached: true,
      extracting: false,
      progress: { completed: chunks.length, total: chunks.length },
      stats: cached?.stats,
    }
  }

  const progress = extractionProgress.get(jobKey) ?? {
    completed: cachedCount,
    total: chunks.length,
  }

  if (!wait) {
    void startBackgroundExtraction(
      accession,
      filename,
      model,
      chunks,
      entries,
      pending,
      cachePath,
      jobKey,
    )
    return {
      accession,
      filename,
      model,
      configured: true,
      chunks: entries,
      cached: cachedCount === chunks.length,
      extracting: true,
      progress,
    }
  }

  return startBackgroundExtraction(
    accession,
    filename,
    model,
    chunks,
    entries,
    pending,
    cachePath,
    jobKey,
  )
}
