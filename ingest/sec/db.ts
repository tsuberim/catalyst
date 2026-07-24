import fs from 'node:fs'
import Database from 'better-sqlite3'
import { createSqliteRepo, type SecRepo } from './repo.ts'
import { DATA_DIR, DB_PATH } from './paths.ts'

let db: Database.Database | null = null
let repo: SecRepo | null = null

export function getDb(): Database.Database {
  if (db) return db
  fs.mkdirSync(DATA_DIR, { recursive: true })
  db = new Database(DB_PATH)
  db.pragma('journal_mode = WAL')
  db.pragma('foreign_keys = ON')
  migrate(db)
  return db
}

export function getRepo(): SecRepo {
  if (!repo) repo = createSqliteRepo(getDb())
  return repo
}

function migrate(database: Database.Database): void {
  database.exec(`CREATE TABLE IF NOT EXISTS _meta (key TEXT PRIMARY KEY, value TEXT)`)
  const row = database
    .prepare(`SELECT value FROM _meta WHERE key = 'schema_version'`)
    .get() as { value: string } | undefined
  if (row?.value === '4') return

  if (row?.value === '3') {
    database.exec(`
      CREATE TABLE IF NOT EXISTS events (
        id INTEGER PRIMARY KEY,
        cik TEXT NOT NULL,
        source TEXT NOT NULL,
        kind TEXT NOT NULL,
        external_id TEXT NOT NULL,
        title TEXT NOT NULL,
        summary TEXT,
        url TEXT,
        published_at TEXT NOT NULL,
        raw_json TEXT,
        UNIQUE (cik, source, external_id),
        FOREIGN KEY (cik) REFERENCES companies(cik)
      );
      CREATE INDEX IF NOT EXISTS idx_events_cik_date ON events(cik, published_at DESC);
    `)
    database
      .prepare(`INSERT OR REPLACE INTO _meta (key, value) VALUES ('schema_version', '4')`)
      .run()
    return
  }

  if (row?.value === '2') {
    database.exec(`
      CREATE TABLE IF NOT EXISTS facts (
        id INTEGER PRIMARY KEY,
        cik TEXT NOT NULL,
        accession_number TEXT NOT NULL,
        taxonomy TEXT NOT NULL,
        concept TEXT NOT NULL,
        unit TEXT NOT NULL,
        end_date TEXT,
        start_date TEXT,
        value REAL NOT NULL,
        fy INTEGER,
        fp TEXT,
        form TEXT,
        filed TEXT,
        frame TEXT,
        UNIQUE (cik, accession_number, taxonomy, concept, unit, end_date, start_date, frame),
        FOREIGN KEY (cik) REFERENCES companies(cik)
      );
      CREATE INDEX IF NOT EXISTS idx_facts_cik_accession ON facts(cik, accession_number);
      CREATE INDEX IF NOT EXISTS idx_facts_accession_concept ON facts(accession_number, taxonomy, concept);
    `)
    database
      .prepare(`INSERT OR REPLACE INTO _meta (key, value) VALUES ('schema_version', '3')`)
      .run()
    return
  }

  database.exec(`
    DROP TABLE IF EXISTS facts;
    DROP TABLE IF EXISTS filings;
    DROP TABLE IF EXISTS companies;
    DROP TABLE IF EXISTS ticker_map;

    CREATE TABLE ticker_map (
      sec_index INTEGER PRIMARY KEY,
      cik_str INTEGER NOT NULL,
      cik TEXT NOT NULL,
      ticker TEXT NOT NULL,
      title TEXT NOT NULL
    );
    CREATE INDEX idx_ticker_map_ticker ON ticker_map(ticker);
    CREATE INDEX idx_ticker_map_cik ON ticker_map(cik);

    CREATE TABLE companies (
      cik TEXT PRIMARY KEY,
      entity_type TEXT,
      sic TEXT,
      sic_description TEXT,
      owner_org TEXT,
      insider_transaction_for_owner_exists INTEGER,
      insider_transaction_for_issuer_exists INTEGER,
      name TEXT NOT NULL,
      tickers_json TEXT,
      exchanges_json TEXT,
      ein TEXT,
      lei TEXT,
      description TEXT,
      website TEXT,
      investor_website TEXT,
      category TEXT,
      fiscal_year_end TEXT,
      state_of_incorporation TEXT,
      state_of_incorporation_description TEXT,
      addresses_json TEXT,
      phone TEXT,
      flags TEXT,
      former_names_json TEXT,
      synced_at TEXT NOT NULL
    );

    CREATE TABLE filings (
      accession_number TEXT PRIMARY KEY,
      cik TEXT NOT NULL,
      filing_date TEXT NOT NULL,
      report_date TEXT,
      acceptance_date_time TEXT,
      act TEXT,
      form TEXT NOT NULL,
      file_number TEXT,
      film_number TEXT,
      items TEXT,
      core_type TEXT,
      size INTEGER,
      is_xbrl INTEGER,
      is_inline_xbrl INTEGER,
      is_xbrl_numeric INTEGER,
      primary_document TEXT,
      primary_doc_description TEXT,
      FOREIGN KEY (cik) REFERENCES companies(cik)
    );
    CREATE INDEX idx_filings_cik_date ON filings(cik, filing_date DESC);
    CREATE INDEX idx_filings_form ON filings(form);

    CREATE TABLE facts (
      id INTEGER PRIMARY KEY,
      cik TEXT NOT NULL,
      accession_number TEXT NOT NULL,
      taxonomy TEXT NOT NULL,
      concept TEXT NOT NULL,
      unit TEXT NOT NULL,
      end_date TEXT,
      start_date TEXT,
      value REAL NOT NULL,
      fy INTEGER,
      fp TEXT,
      form TEXT,
      filed TEXT,
      frame TEXT,
      UNIQUE (cik, accession_number, taxonomy, concept, unit, end_date, start_date, frame),
      FOREIGN KEY (cik) REFERENCES companies(cik)
    );
    CREATE INDEX idx_facts_cik_accession ON facts(cik, accession_number);
    CREATE INDEX idx_facts_accession_concept ON facts(accession_number, taxonomy, concept);

    CREATE TABLE events (
      id INTEGER PRIMARY KEY,
      cik TEXT NOT NULL,
      source TEXT NOT NULL,
      kind TEXT NOT NULL,
      external_id TEXT NOT NULL,
      title TEXT NOT NULL,
      summary TEXT,
      url TEXT,
      published_at TEXT NOT NULL,
      raw_json TEXT,
      UNIQUE (cik, source, external_id),
      FOREIGN KEY (cik) REFERENCES companies(cik)
    );
    CREATE INDEX idx_events_cik_date ON events(cik, published_at DESC);
  `)
  database
    .prepare(`INSERT OR REPLACE INTO _meta (key, value) VALUES ('schema_version', '4')`)
    .run()
}

export function closeDb(): void {
  if (db) {
    db.close()
    db = null
    repo = null
  }
}
