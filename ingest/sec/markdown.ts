import fs from 'node:fs'
import path from 'node:path'
import { documentKind, fetchFilingDocument } from './document.ts'
import { convertSecHtmlToMarkdown } from './html-to-markdown.ts'
import { filingDir } from './paths.ts'

/** Bump when conversion logic changes (invalidates cached .md files). */
const MARKDOWN_CACHE_VERSION = 3

function markdownCachePath(cik: string, accession: string, filename: string): string {
  const safe = filename.replace(/[/\\]/g, '__')
  return path.join(filingDir(cik, accession), `${safe}.v${MARKDOWN_CACHE_VERSION}.md`)
}

function fenceCode(text: string, lang?: string): string {
  const fence = '```'
  const body = text.replace(/\r\n/g, '\n')
  return `${fence}${lang ?? ''}\n${body}\n${fence}\n`
}

export type FilingMarkdown = {
  accession: string
  filename: string
  kind: 'html' | 'xml' | 'text' | 'image'
  markdown: string
  cached: boolean
}

export async function convertFilingToMarkdown(
  cik: string,
  accession: string,
  filename: string,
): Promise<FilingMarkdown> {
  const cachePath = markdownCachePath(cik, accession, filename)
  if (fs.existsSync(cachePath)) {
    const raw = await fetchFilingDocument(cik, accession, filename)
    const kind = documentKind(filename, raw)
    return {
      accession,
      filename,
      kind,
      markdown: fs.readFileSync(cachePath, 'utf8'),
      cached: true,
    }
  }

  const raw = await fetchFilingDocument(cik, accession, filename)
  const kind = documentKind(filename, raw)
  let markdown: string

  switch (kind) {
    case 'html':
      markdown = await convertSecHtmlToMarkdown(raw)
      break
    case 'xml':
      markdown = fenceCode(raw, 'xml')
      break
    case 'text':
      markdown = /\.json$/i.test(filename) ? fenceCode(raw, 'json') : fenceCode(raw)
      break
    case 'image':
      markdown = `![${filename}](${filename})\n`
      break
  }

  fs.mkdirSync(path.dirname(cachePath), { recursive: true })
  fs.writeFileSync(cachePath, markdown)

  return { accession, filename, kind, markdown, cached: false }
}
