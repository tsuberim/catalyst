import { serve } from '@hono/node-server'
import { Hono } from 'hono'
import { cors } from 'hono/cors'
import { closeDb, getRepo } from './db.ts'
import { listTimeline } from './events.ts'
import { fetchTranscript, formatTranscriptText } from '../finnhub/client.ts'
import {
  fetchFilingAsset,
  fetchFilingDocument,
  isSafeSubmissionFilename,
  listSubmissionFiles,
  prepareDocumentContent,
} from './document.ts'
import { getFilingChunkFacts } from './chunk-facts.ts'
import { getFilingMarkdownChunks } from './markdown-chunks.ts'
import { convertFilingToMarkdown } from './markdown.ts'
import {
  getCompany,
  getFiling,
  listCompanies,
  listConcepts,
  getCompanyConceptSeries,
  listFacts,
  listFilings,
  searchFilings,
} from './query.ts'
import { ensureMacroSynced } from '../damodaran/sync.ts'
import {
  getErpSnapshot,
  getMacroSummary,
  searchCountryRisk,
  searchIndustryBetas,
  searchReitCapRates,
} from '../damodaran/query.ts'
import { lookupErpValue } from '../damodaran/erp-lookup.ts'
import { lookupMacroValue } from '../damodaran/macro-lookup.ts'
import { getMarketQuote } from '../market/cache.ts'
import { syncTicker } from './sync.ts'
import { searchTickers } from './tickers.ts'
import { loadFilingXbrl } from './xbrl/load.ts'

const app = new Hono()
app.use('*', cors())

app.get('/api/health', (c) => c.json({ ok: true }))

app.get('/api/macro/summary', async (c) => {
  try {
    const summary = getMacroSummary() ?? (await ensureMacroSynced())
    return c.json(summary)
  } catch (err) {
    return c.json(
      { error: err instanceof Error ? err.message : String(err) },
      502,
    )
  }
})

app.get('/api/macro/erp', async (c) => {
  try {
    const erp = getErpSnapshot() ?? (await ensureMacroSynced()).erp
    const qb = c.req.query('quarters_back')
    if (qb !== undefined) {
      const quartersBack = Number(qb)
      if (!Number.isFinite(quartersBack) || quartersBack < 0) {
        return c.json({ error: 'Invalid quarters_back' }, 400)
      }
      const nowRaw = c.req.query('now')
      const now = nowRaw ? new Date(nowRaw) : new Date()
      const result = lookupErpValue(erp, now, quartersBack)
      if (!result) {
        return c.json(
          { error: `No ERP data on or before NOW minus ${quartersBack} quarter(s)` },
          404,
        )
      }
      return c.json({
        value: result.value,
        quarters_back: quartersBack,
        proxied: result.proxied,
        ...(result.message ? { message: result.message } : {}),
      })
    }
    return c.json(erp)
  } catch (err) {
    return c.json(
      { error: err instanceof Error ? err.message : String(err) },
      502,
    )
  }
})

app.get('/api/macro/lookup', async (c) => {
  try {
    const name = c.req.query('name')
    if (!name?.trim()) return c.json({ error: 'Missing name' }, 400)

    const summary = getMacroSummary() ?? (await ensureMacroSynced())
    const quartersBackRaw = c.req.query('quarters_back')
    const quartersBack =
      quartersBackRaw != null && quartersBackRaw !== '' ? Number(quartersBackRaw) : 0
    if (!Number.isFinite(quartersBack) || quartersBack < 0) {
      return c.json({ error: 'Invalid quarters_back' }, 400)
    }

    const nowRaw = c.req.query('now')
    const now = nowRaw ? new Date(nowRaw) : new Date()
    const result = lookupMacroValue(summary, name, now, quartersBack, {
      country: c.req.query('country') ?? undefined,
      industry: c.req.query('industry') ?? undefined,
      property_type: c.req.query('property_type') ?? undefined,
    })
    if (!result) {
      return c.json({ error: `No macro data for ${JSON.stringify(name)}` }, 404)
    }
    return c.json(result)
  } catch (err) {
    return c.json(
      { error: err instanceof Error ? err.message : String(err) },
      502,
    )
  }
})

app.get('/api/macro/country-risk', async (c) => {
  try {
    if (!getMacroSummary()) await ensureMacroSynced()
    const q = c.req.query('q') ?? ''
    const limitRaw = c.req.query('limit')
    const limit = limitRaw != null && limitRaw !== '' ? Number(limitRaw) : undefined
    const dataset = getMacroSummary()?.countryRisk
    if (!dataset) return c.json({ error: 'Macro cache empty' }, 503)
    return c.json({
      ...dataset,
      rows: searchCountryRisk(q, limit),
    })
  } catch (err) {
    return c.json(
      { error: err instanceof Error ? err.message : String(err) },
      502,
    )
  }
})

app.get('/api/macro/industry-betas', async (c) => {
  try {
    if (!getMacroSummary()) await ensureMacroSynced()
    const q = c.req.query('q') ?? ''
    const limitRaw = c.req.query('limit')
    const limit = limitRaw != null && limitRaw !== '' ? Number(limitRaw) : undefined
    const dataset = getMacroSummary()?.industryBetas
    if (!dataset) return c.json({ error: 'Macro cache empty' }, 503)
    return c.json({
      ...dataset,
      rows: searchIndustryBetas(q, limit),
    })
  } catch (err) {
    return c.json(
      { error: err instanceof Error ? err.message : String(err) },
      502,
    )
  }
})

app.get('/api/macro/reit-cap-rates', async (c) => {
  try {
    if (!getMacroSummary()) await ensureMacroSynced()
    const q = c.req.query('q') ?? ''
    const limitRaw = c.req.query('limit')
    const limit = limitRaw != null && limitRaw !== '' ? Number(limitRaw) : undefined
    const dataset = getMacroSummary()?.reitCapRates
    if (!dataset) return c.json({ error: 'Macro cache empty' }, 503)
    return c.json({
      ...dataset,
      rows: searchReitCapRates(q, limit),
    })
  } catch (err) {
    return c.json(
      { error: err instanceof Error ? err.message : String(err) },
      502,
    )
  }
})

app.get('/api/tickers/search', async (c) => {
  const q = c.req.query('q') ?? ''
  const rows = await searchTickers(q)
  return c.json(rows)
})

app.get('/api/filings/search', (c) => {
  const q = c.req.query('q') ?? ''
  const limit = Number(c.req.query('limit') ?? 20)
  return c.json(searchFilings(q, limit))
})

app.get('/api/filings/:accession/xbrl', async (c) => {
  const accession = c.req.param('accession')
  const filing = getFiling(accession)
  if (!filing) return c.json({ error: 'Filing not found' }, 404)
  try {
    const payload = await loadFilingXbrl(filing.cik, accession)
    return c.json(payload)
  } catch (err) {
    return c.json(
      { error: err instanceof Error ? err.message : String(err) },
      400,
    )
  }
})

app.get('/api/filings/:accession/files', async (c) => {
  const accession = c.req.param('accession')
  const filing = getFiling(accession)
  if (!filing) {
    return c.json({ error: 'Filing not found' }, 404)
  }
  try {
    const files = await listSubmissionFiles(
      filing.cik,
      filing.accession_number,
      filing.primary_document,
    )
    return c.json({
      accession: filing.accession_number,
      primary_document: filing.primary_document,
      files,
    })
  } catch (err) {
    return c.json(
      { error: err instanceof Error ? err.message : String(err) },
      400,
    )
  }
})

app.get('/api/filings/:accession/chunks/facts', async (c) => {
  const accession = c.req.param('accession')
  const filing = getFiling(accession)
  if (!filing?.primary_document) {
    return c.json({ error: 'Filing or primary document not found' }, 404)
  }
  const requested = c.req.query('file')?.trim()
  const filename = requested || filing.primary_document
  if (!isSafeSubmissionFilename(filename)) {
    return c.json({ error: 'Invalid file name' }, 400)
  }
  try {
    const wait = c.req.query('wait') !== '0'
    const result = await getFilingChunkFacts(
      filing.cik,
      filing.accession_number,
      filename,
      { wait },
    )
    return c.json(result)
  } catch (err) {
    return c.json(
      { error: err instanceof Error ? err.message : String(err) },
      400,
    )
  }
})

app.get('/api/filings/:accession/chunks', async (c) => {
  const accession = c.req.param('accession')
  const filing = getFiling(accession)
  if (!filing?.primary_document) {
    return c.json({ error: 'Filing or primary document not found' }, 404)
  }
  const requested = c.req.query('file')?.trim()
  const filename = requested || filing.primary_document
  if (!isSafeSubmissionFilename(filename)) {
    return c.json({ error: 'Invalid file name' }, 400)
  }
  try {
    const result = await getFilingMarkdownChunks(
      filing.cik,
      filing.accession_number,
      filename,
    )
    return c.json(result)
  } catch (err) {
    return c.json(
      { error: err instanceof Error ? err.message : String(err) },
      400,
    )
  }
})

app.get('/api/filings/:accession/markdown', async (c) => {
  const accession = c.req.param('accession')
  const filing = getFiling(accession)
  if (!filing?.primary_document) {
    return c.json({ error: 'Filing or primary document not found' }, 404)
  }
  const requested = c.req.query('file')?.trim()
  const filename = requested || filing.primary_document
  if (!isSafeSubmissionFilename(filename)) {
    return c.json({ error: 'Invalid file name' }, 400)
  }
  try {
    const result = await convertFilingToMarkdown(
      filing.cik,
      filing.accession_number,
      filename,
    )
    return c.json(result)
  } catch (err) {
    return c.json(
      { error: err instanceof Error ? err.message : String(err) },
      400,
    )
  }
})

app.get('/api/filings/:accession/document', async (c) => {
  const accession = c.req.param('accession')
  const filing = getFiling(accession)
  if (!filing?.primary_document) {
    return c.json({ error: 'Filing or primary document not found' }, 404)
  }
  const requested = c.req.query('file')?.trim()
  const filename = requested || filing.primary_document
  if (!isSafeSubmissionFilename(filename)) {
    return c.json({ error: 'Invalid file name' }, 400)
  }
  try {
    const raw = await fetchFilingDocument(
      filing.cik,
      filing.accession_number,
      filename,
    )
    const prepared = prepareDocumentContent(
      raw,
      filing.cik,
      filing.accession_number,
      filename,
    )
    return c.json({
      accession: filing.accession_number,
      filename,
      is_primary: filename === filing.primary_document,
      kind: prepared.kind,
      html: prepared.html,
      text: prepared.text,
    })
  } catch (err) {
    return c.json(
      { error: err instanceof Error ? err.message : String(err) },
      400,
    )
  }
})

app.get('/api/filings/:accession/assets/:assetPath{.+}', async (c) => {
  const accession = c.req.param('accession')
  const assetPath = c.req.param('assetPath')
  const filing = getFiling(accession)
  if (!filing?.primary_document || !assetPath) {
    return c.json({ error: 'Filing asset not found' }, 404)
  }
  try {
    const res = await fetchFilingAsset(
      filing.cik,
      filing.accession_number,
      filing.primary_document,
      assetPath,
    )
    const headers = new Headers()
    const type = res.headers.get('Content-Type')
    if (type) headers.set('Content-Type', type)
    headers.set('Cache-Control', 'public, max-age=86400')
    return new Response(res.body, { status: res.status, headers })
  } catch (err) {
    return c.json(
      { error: err instanceof Error ? err.message : String(err) },
      400,
    )
  }
})

app.get('/api/companies', (c) => c.json(listCompanies()))

app.get('/api/companies/:id', (c) => {
  const company = getCompany(c.req.param('id'))
  if (!company) return c.json({ error: 'Not found — sync first' }, 404)
  return c.json(company)
})

app.post('/api/companies/:ticker/sync', async (c) => {
  const ticker = c.req.param('ticker')
  try {
    const result = await syncTicker(ticker)
    return c.json(result)
  } catch (err) {
    return c.json(
      { error: err instanceof Error ? err.message : String(err) },
      400,
    )
  }
})

app.get('/api/companies/:id/filings', (c) => {
  const company = getCompany(c.req.param('id'))
  if (!company) return c.json({ error: 'Not found' }, 404)
  const form = c.req.query('form') || undefined
  const q = c.req.query('q') || undefined
  const limit = Number(c.req.query('limit') ?? 200)
  return c.json(listFilings(company.cik, { form, q, limit }))
})

app.get('/api/companies/:id/concepts', (c) => {
  const company = getCompany(c.req.param('id'))
  if (!company) return c.json({ error: 'Not found' }, 404)
  const accession = c.req.query('accession') || undefined
  const q = c.req.query('q') ?? ''
  const limit = Number(c.req.query('limit') ?? 200)
  return c.json(listConcepts(company.cik, { accession, q, limit }))
})

app.get('/api/companies/:id/facts', (c) => {
  const company = getCompany(c.req.param('id'))
  if (!company) return c.json({ error: 'Not found' }, 404)
  const concept = c.req.query('concept')
  const accession = c.req.query('accession')
  if (!concept || !accession) {
    return c.json({ error: 'concept and accession query required' }, 400)
  }
  const taxonomy = c.req.query('taxonomy') || undefined
  const limit = Number(c.req.query('limit') ?? 100)
  return c.json(listFacts(company.cik, { accession, concept, taxonomy, limit }))
})

app.get('/api/companies/:id/xbrl/series', (c) => {
  const id = c.req.param('id')
  const concept = c.req.query('concept')?.trim()
  if (!concept) return c.json({ error: 'concept query required' }, 400)
  const company = getCompany(id)
  if (!company) return c.json({ error: 'Not found — sync first' }, 404)
  return c.json(getCompanyConceptSeries(id, concept))
})

app.get('/api/companies/:id/market', async (c) => {
  const company = getCompany(c.req.param('id'))
  if (!company) return c.json({ error: 'Not found' }, 404)
  const ticker = company.ticker ?? company.tickers?.[0]
  if (!ticker) return c.json({ error: 'Company has no ticker symbol' }, 400)
  const rangeRaw = c.req.query('range') ?? '1mo'
  const range = rangeRaw === '3mo' || rangeRaw === '6mo' || rangeRaw === '1y' ? rangeRaw : '1mo'
  try {
    const quote = await getMarketQuote(ticker, range)
    return c.json(quote)
  } catch (err) {
    return c.json(
      { error: err instanceof Error ? err.message : String(err) },
      400,
    )
  }
})

app.get('/api/companies/:id/events', async (c) => {
  const company = getCompany(c.req.param('id'))
  if (!company) return c.json({ error: 'Not found' }, 404)
  const from = c.req.query('from') || undefined
  const to = c.req.query('to') || undefined
  const limit = Number(c.req.query('limit') ?? 200)
  try {
    const items = await listTimeline(company.cik, { from, to, limit })
    return c.json(items)
  } catch (err) {
    return c.json(
      { error: err instanceof Error ? err.message : String(err) },
      400,
    )
  }
})

app.get('/api/events/:id/news', async (c) => {
  const id = Number(c.req.param('id'))
  if (!Number.isFinite(id)) return c.json({ error: 'Invalid id' }, 400)
  const row = getRepo().getEvent(id)
  if (!row || row.kind !== 'news') return c.json({ error: 'Not found' }, 404)
  return c.json({
    id: row.id,
    title: row.title,
    summary: row.summary,
    url: row.url,
    source: row.source,
    date: row.published_at.slice(0, 10),
    published_at: row.published_at,
  })
})

app.get('/api/events/:id/transcript', async (c) => {
  const id = Number(c.req.param('id'))
  if (!Number.isFinite(id)) return c.json({ error: 'Invalid id' }, 400)
  const row = getRepo().getEvent(id)
  if (!row || row.kind !== 'transcript') return c.json({ error: 'Not found' }, 404)
  try {
    const doc = await fetchTranscript(row.external_id)
    if (!doc) {
      return c.json(
        { error: 'Transcript unavailable — may require a Finnhub premium plan' },
        404,
      )
    }
    return c.json({
      id: row.id,
      title: row.title,
      quarter: doc.quarter ?? null,
      year: doc.year ?? null,
      audio: doc.audio ?? null,
      text: formatTranscriptText(doc),
    })
  } catch (err) {
    return c.json(
      { error: err instanceof Error ? err.message : String(err) },
      400,
    )
  }
})

const port = Number(process.env.SEC_API_PORT ?? 8787)

serve({ fetch: app.fetch, port }, (info) => {
  console.log(`SEC API http://localhost:${info.port}`)
  void ensureMacroSynced().catch((err) => {
    console.warn(
      'Macro sync failed (API will retry on demand):',
      err instanceof Error ? err.message : err,
    )
  })
})

function shutdown() {
  closeDb()
  process.exit(0)
}

process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)
