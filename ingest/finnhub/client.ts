import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import type { FinnhubNewsItem, FinnhubTranscript, FinnhubTranscriptListItem } from './types.ts'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const KEY_FILES = ['finhub.key', 'finnhub.key'] as const

let cachedKey: string | undefined

function loadApiKey(): string {
  if (cachedKey !== undefined) return cachedKey

  const fromEnv = process.env.FINNHUB_API_KEY?.trim()
  if (fromEnv) {
    cachedKey = fromEnv
    return fromEnv
  }

  for (const name of KEY_FILES) {
    const filePath = path.join(ROOT, name)
    if (existsSync(filePath)) {
      cachedKey = readFileSync(filePath, 'utf8').trim()
      return cachedKey
    }
  }

  cachedKey = ''
  return ''
}

export function hasFinnhubKey(): boolean {
  return loadApiKey().length > 0
}

export async function fetchCompanyNews(
  symbol: string,
  from: string,
  to: string,
): Promise<FinnhubNewsItem[]> {
  const apiKey = loadApiKey()
  if (!apiKey) return []
  const params = new URLSearchParams({ symbol, from, to, token: apiKey })
  const res = await fetch(`https://finnhub.io/api/v1/company-news?${params}`)
  if (!res.ok) {
    throw new Error(`Finnhub ${res.status} ${res.statusText}`)
  }
  const data = (await res.json()) as FinnhubNewsItem[]
  return Array.isArray(data) ? data : []
}

export async function fetchTranscriptsList(
  symbol: string,
): Promise<FinnhubTranscriptListItem[]> {
  const apiKey = loadApiKey()
  if (!apiKey) return []
  const params = new URLSearchParams({ symbol, token: apiKey })
  const res = await fetch(`https://finnhub.io/api/v1/stock/transcripts/list?${params}`)
  if (!res.ok) return []
  const data = (await res.json()) as { error?: string; transcripts?: FinnhubTranscriptListItem[] }
  if (data.error || !Array.isArray(data.transcripts)) return []
  return data.transcripts
}

export async function fetchTranscript(id: string): Promise<FinnhubTranscript | null> {
  const apiKey = loadApiKey()
  if (!apiKey) return null
  const params = new URLSearchParams({ id, token: apiKey })
  const res = await fetch(`https://finnhub.io/api/v1/stock/transcripts?${params}`)
  if (!res.ok) return null
  const data = (await res.json()) as FinnhubTranscript & { error?: string }
  if (data.error || !data.transcript) return null
  return data
}

export function formatTranscriptText(doc: FinnhubTranscript): string {
  const lines: string[] = []
  for (const segment of doc.transcript ?? []) {
    if (segment.name) lines.push(`${segment.name}:`)
    for (const line of segment.speech ?? []) lines.push(line)
    lines.push('')
  }
  return lines.join('\n').trim()
}
