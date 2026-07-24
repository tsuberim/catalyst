# Catalyst

IDE for financial fundamental analysis.

## Stack

- **Vite** + **React** + **TypeScript**
- **Tailwind CSS** v4
- **shadcn/ui** (component primitives)
- Local **SEC** ingest (submissions JSON → SQLite, mirrors SEC schema)

## Develop

```bash
npm install
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt   # sec2md
npm run dev        # Vite UI (:5173) + SEC API (:8787); /api proxied to API
npm run dev:api    # SEC API only (Hono on :8787)
npm run dev:web    # Vite UI only
```

## SEC ingest

On-demand per ticker; cached under `./data/sec/` (gitignored). SQLite at `data/sec/catalyst.db`.

```bash
npm run sec -- tickers          # company_tickers.json → ticker_map table
npm run sec -- sync AAPL        # submissions + companyfacts → companies, filings, facts
npm run sec -- list
npm run sec -- filings AAPL
```

SQLite schema (mirrors SEC JSON):

| Table | Source |
|-------|--------|
| `ticker_map` | `company_tickers.json` rows (`cik_str`, `ticker`, `title`) |
| `companies` | submissions root scalars + JSON blobs (`tickers`, `exchanges`, `addresses`, `formerNames`) |
| `filings` | `submissions.filings.recent` parallel arrays (all 16 columns) |
| `facts` | `companyfacts` XBRL points (keyed by `accession_number`) |
| `events` | Finnhub company news (cached, keyed by `cik` + `source` + `external_id`) |

Raw JSON cached at `data/sec/raw/{cik}/submissions.json` and `companyfacts.json`. Primary documents cached on first open under `data/sec/filings/`.

Optional: set `SEC_USER_AGENT` to a descriptive string with a real contact email (SEC fair-access). Default: `Catalyst Research research@catalyst.local`. Rate limit ~120ms between requests.

API (via `dev:api`): `/api/health`, `GET /api/tickers/search`, `POST /api/companies/:ticker/sync`, `GET /api/companies/:id`, `GET /api/companies/:id/filings`, `GET /api/companies/:id/events`, `GET /api/companies/:id/concepts?accession=…`, `GET /api/companies/:id/facts?accession=…&concept=…`, `GET /api/filings/:accession/document`.

## Finnhub news (Events timeline)

Company news from Finnhub is merged with SEC filings into a unified timeline on the **Events** tab in the left sidebar.

Set `FINNHUB_API_KEY` in your environment, or place the key in `finhub.key` (or `finnhub.key`) at the project root — one line, no quotes. The file is gitignored. Env var takes precedence if both are set. Free tier: 1 year of company news. Without a key, the Events tab still shows filings; mock mode includes sample news rows.

```bash
# option A: env var
export FINNHUB_API_KEY=your_key_here

# option B: key file (used when FINNHUB_API_KEY is unset)
echo 'your_key_here' > finhub.key

npm run dev
```

News is cached in SQLite (`events` table) and refreshed at most once per hour per company. API: `GET /api/companies/:id/events?from=&to=&limit=`.

## Build

```bash
npm run build
```

## Macro data (Damodaran)

Reference macro series from [Aswath Damodaran’s data pages](https://pages.stern.nyu.edu/~adamodar/) are scraped into SQLite (`macro_cache` table) and cached on disk under `data/damodaran/raw/` (gitignored).

| Dataset | Source | Refresh |
|---------|--------|---------|
| Implied ERP + US risk-free rate | `New_Home_Page/home.htm` | Daily |
| Country risk premiums / ERP by country | Latest `pc/datasets/ctryprem*.xlsx` (auto-discovered from home page) | Daily |
| US industry unlevered betas | `New_Home_Page/datafile/Betas.html` | Daily |

```bash
npm run macro -- sync          # fetch + parse now
npm run macro -- sync --force  # ignore 24h cache
```

The API refreshes on startup (non-blocking) and at most once per 24 hours. Optional `DAMODARAN_USER_AGENT` env var sets the scrape User-Agent.

API: `GET /api/macro/summary`, `GET /api/macro/erp`, `GET /api/macro/country-risk?q=`, `GET /api/macro/industry-betas?q=`.

UI: **Macro** tab in the left sidebar (headline ERP/risk-free, searchable country table, industry beta lookup). Mock mode falls back to `mockMacroSummary()` when the API is unavailable.
