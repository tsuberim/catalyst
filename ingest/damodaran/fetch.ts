const USER_AGENT =
  process.env.DAMODARAN_USER_AGENT ??
  'Catalyst Research IDE (macro ingest; contact: research@catalyst.local)'

export const DAMODARAN_BASE = 'https://pages.stern.nyu.edu/~adamodar'
export const HOME_URL = `${DAMODARAN_BASE}/New_Home_Page/home.htm`
export const BETAS_URL = `${DAMODARAN_BASE}/New_Home_Page/datafile/Betas.html`
export const PBVDATA_URL = `${DAMODARAN_BASE}/New_Home_Page/datafile/pbvdata.html`
export const WACC_URL = `${DAMODARAN_BASE}/New_Home_Page/datafile/wacc.html`
export const ERP_BYMONTH_URL = `${DAMODARAN_BASE}/pc/implprem/ERPbymonth.xlsx`
export const HIST_IMPL_URL = `${DAMODARAN_BASE}/pc/datasets/histimpl.xls`

const REIT_SECTOR_RE = /\b(?:r\.?\s*e\.?\s*i\.?\s*t\.?|real estate|retail\s*\(reits\))/i
export const isReitSector = (name: string): boolean => REIT_SECTOR_RE.test(name)

export const macroCacheTtlMs = (): number =>
  Number(process.env.MACRO_CACHE_TTL_MS ?? 24 * 60 * 60 * 1000)

export async function fetchDamodaranText(url: string): Promise<string> {
  const res = await fetch(url, {
    headers: { 'User-Agent': USER_AGENT, Accept: 'text/html,application/xhtml+xml' },
  })
  if (!res.ok) {
    throw new Error(`Damodaran fetch failed (${res.status}): ${url}`)
  }
  return res.text()
}

export async function fetchDamodaranBytes(url: string): Promise<Buffer> {
  const res = await fetch(url, {
    headers: {
      'User-Agent': USER_AGENT,
      Accept: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,*/*',
    },
  })
  if (!res.ok) {
    throw new Error(`Damodaran fetch failed (${res.status}): ${url}`)
  }
  return Buffer.from(await res.arrayBuffer())
}

/** Latest mid-year country risk workbook linked from the home page. */
export function discoverCountryRiskUrl(homeHtml: string): string {
  const matches = [
    ...homeHtml.matchAll(
      /href="(https:\/\/pages\.stern\.nyu\.edu\/~adamodar\/pc\/datasets\/ctryprem[^"]+\.xlsx)"/gi,
    ),
  ].map((m) => m[1])

  if (!matches.length) {
    return `${DAMODARAN_BASE}/pc/datasets/ctrypremJuly26.xlsx`
  }

  const ranked = [...new Set(matches)].sort((a, b) => {
    const score = (url: string) => {
      const m = url.match(/ctryprem(?:(\w+)(\d{2}))?\.xlsx/i)
      if (!m) return 0
      if (!m[1]) return 100
      const monthOrder: Record<string, number> = {
        Jan: 1,
        January: 1,
        Apr: 4,
        April: 4,
        July: 7,
        Jul: 7,
      }
      const month = monthOrder[m[1]] ?? 0
      const year = Number(m[2] ?? '0')
      return year * 100 + month
    }
    return score(b) - score(a)
  })

  return ranked[0]!
}
