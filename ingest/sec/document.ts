import fs from 'node:fs'
import path from 'node:path'
import { secFetch, secJson, secText } from './client.ts'
import { cikPad, filingDir } from './paths.ts'
import type { SecFilingIndex, SecIndexItem, SubmissionFile } from './types.ts'

const SEC_ORIGIN = 'https://www.sec.gov'

export function primaryDocumentUrl(
  cik: string,
  accession: string,
  filename: string,
): string {
  const cikInt = Number.parseInt(cikPad(cik), 10)
  const accn = accession.replace(/-/g, '')
  return `https://www.sec.gov/Archives/edgar/data/${cikInt}/${accn}/${encodeURIComponent(filename)}`
}

export function filingBaseUrl(cik: string, accession: string, filename: string): string {
  const url = primaryDocumentUrl(cik, accession, filename)
  return url.slice(0, url.lastIndexOf('/') + 1)
}

export function resolveFilingUrl(relative: string, baseUrl: string): string {
  const trimmed = relative.trim()
  if (
    !trimmed ||
    trimmed.startsWith('#') ||
    /^mailto:/i.test(trimmed) ||
    /^javascript:/i.test(trimmed) ||
    /^data:/i.test(trimmed)
  ) {
    return relative
  }
  if (/^https?:\/\//i.test(trimmed)) return trimmed
  if (trimmed.startsWith('//')) return `https:${trimmed}`
  if (trimmed.startsWith('/')) return `${SEC_ORIGIN}${trimmed}`
  return new URL(trimmed, baseUrl).href
}

export function assetProxyUrl(
  accession: string,
  relative: string,
  baseUrl: string,
): string {
  const resolved = resolveFilingUrl(relative, baseUrl)
  const accn = accession.replace(/-/g, '')
  const marker = `/${accn}/`
  const idx = resolved.indexOf(marker)
  const assetPath =
    idx === -1
      ? (resolved.split('/').pop() ?? relative)
      : resolved.slice(idx + marker.length)
  const encoded = assetPath
    .split('/')
    .filter(Boolean)
    .map(encodeURIComponent)
    .join('/')
  return `/api/filings/${encodeURIComponent(accession)}/assets/${encoded}`
}

/** Resolve relative img src / anchor href for in-app rendering (images via API proxy). */
export function rewriteDocumentUrls(
  html: string,
  baseUrl: string,
  accession: string,
): string {
  return html.replace(
    /\b(src|href)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi,
    (match, attr, dq, sq, uq) => {
      const rel = dq ?? sq ?? uq
      if (!rel) return match
      const name = String(attr).toLowerCase()
      const quote = dq != null ? '"' : sq != null ? "'" : ''
      const value =
        name === 'src'
          ? assetProxyUrl(accession, rel, baseUrl)
          : resolveFilingUrl(rel, baseUrl)
      return `${name}=${quote}${value}${quote}`
    },
  )
}

export function prepareDocumentHtml(
  html: string,
  cik: string,
  accession: string,
  filename: string,
): string {
  return rewriteDocumentUrls(html, filingBaseUrl(cik, accession, filename), accession)
}

function filingIndexUrl(cik: string, accession: string, filename: string): string {
  return `${filingBaseUrl(cik, accession, filename)}index.json`
}

function normalizeIndexItems(item: SecIndexItem | SecIndexItem[] | undefined): SecIndexItem[] {
  if (!item) return []
  return Array.isArray(item) ? item : [item]
}

function indexItemSize(size: string | undefined): number | null {
  if (size == null || size === '') return null
  const n = Number.parseInt(size, 10)
  return Number.isFinite(n) ? n : null
}


function isImageDocument(name: string): boolean {
  return /\.(png|jpe?g|gif|svg|webp)$/i.test(name)
}

/** Reject path traversal; allow SEC subfolders like `xslF345X06/form4.xml`. */
export function isSafeSubmissionFilename(name: string): boolean {
  if (!name || name.includes('\\') || name.includes('..')) return false
  if (name.startsWith('/') || name.includes('/./')) return false
  return true
}

export async function fetchFilingIndex(
  cik: string,
  accession: string,
  primaryDocument: string,
): Promise<SecIndexItem[]> {
  const dir = filingDir(cik, accession)
  const cachePath = path.join(dir, 'index.json')

  if (fs.existsSync(cachePath)) {
    const cached = JSON.parse(fs.readFileSync(cachePath, 'utf8')) as SecFilingIndex
    return normalizeIndexItems(cached.directory?.item)
  }

  const url = filingIndexUrl(cik, accession, primaryDocument)
  const index = await secJson<SecFilingIndex>(url)
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(cachePath, JSON.stringify(index))
  return normalizeIndexItems(index.directory?.item)
}

export async function listSubmissionFiles(
  cik: string,
  accession: string,
  primaryDocument: string | null,
): Promise<SubmissionFile[]> {
  if (!primaryDocument) return []

  const items = await fetchFilingIndex(cik, accession, primaryDocument)
  const files: SubmissionFile[] = items
    .filter((item) => item.name && item.name !== 'index.json' && item.name !== 'index.htm')
    .map((item) => ({
      name: item.name,
      type: item.type?.trim() || null,
      size: indexItemSize(item.size),
      description: item.description?.trim() || null,
      is_primary: item.name === primaryDocument,
    }))

  if (primaryDocument && !files.some((f) => f.name === primaryDocument)) {
    files.unshift({
      name: primaryDocument,
      type: null,
      size: null,
      description: null,
      is_primary: true,
    })
  }

  files.sort((a, b) => {
    if (a.is_primary !== b.is_primary) return a.is_primary ? -1 : 1
    return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })
  })

  return files
}

export async function fetchFilingDocument(
  cik: string,
  accession: string,
  filename: string,
): Promise<string> {
  const cachePath = path.join(filingDir(cik, accession), filename)
  if (fs.existsSync(cachePath)) {
    return fs.readFileSync(cachePath, 'utf8')
  }

  const url = primaryDocumentUrl(cik, accession, filename)
  const text = await secText(url)
  fs.mkdirSync(path.dirname(cachePath), { recursive: true })
  fs.writeFileSync(cachePath, text)
  return text
}

export async function fetchPrimaryDocument(
  cik: string,
  accession: string,
  filename: string,
): Promise<string> {
  return fetchFilingDocument(cik, accession, filename)
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

export type DocumentKind = 'html' | 'xml' | 'text' | 'image'

export type PreparedDocument = {
  kind: DocumentKind
  html?: string
  text?: string
}

function looksLikeHtml(content: string): boolean {
  const head = content.trimStart().slice(0, 800)
  if (/^<\?xml\b/i.test(head)) return false
  if (/^<!DOCTYPE\s+html\b/i.test(head)) return true
  if (/^<html[\s>]/i.test(head)) return true
  return false
}

export function documentKind(filename: string, content?: string): DocumentKind {
  if (/\.(html?|shtml)$/i.test(filename)) return 'html'
  if (/\.(txt|json)$/i.test(filename)) return 'text'
  if (isImageDocument(filename)) return 'image'
  if (/\.(xml|xsd)$/i.test(filename)) {
    if (content && looksLikeHtml(content)) return 'html'
    return 'xml'
  }
  if (content && looksLikeHtml(content)) return 'html'
  return 'text'
}

export function prepareDocumentContent(
  raw: string,
  cik: string,
  accession: string,
  filename: string,
): PreparedDocument {
  const kind = documentKind(filename, raw)
  switch (kind) {
    case 'html':
      return { kind, html: prepareDocumentHtml(raw, cik, accession, filename) }
    case 'xml':
      return { kind, text: raw }
    case 'text':
      return { kind, text: raw.length > 200_000 ? raw.slice(0, 200_000) : raw }
    case 'image': {
      const src = assetProxyUrl(accession, filename, filingBaseUrl(cik, accession, filename))
      return {
        kind,
        html: `<figure class="report-image"><img src="${src}" alt="${escapeHtml(filename)}" /></figure>`,
      }
    }
  }
}

export async function fetchFilingAsset(
  cik: string,
  accession: string,
  primaryDocument: string,
  assetPath: string,
): Promise<Response> {
  const baseUrl = filingBaseUrl(cik, accession, primaryDocument)
  const url = resolveFilingUrl(decodeURIComponent(assetPath), baseUrl)
  return secFetch(url)
}
