/** Default model script — loaded on first open, reset via editor toolbar. */
export const DCF_TEMPLATE = `# aapl_dcf.py — Catalyst sandbox DCF (AAPL-linked XBRL concepts)
#
# Injected globals & helpers (available every run):
#
#   NOW = datetime.datetime
#       As-of date from the timeline slider. All sandbox data (XBRL, macro) is
#       filtered to snapshot/fact dates on or before NOW — no future data.
#
#   TICKER = str
#       Uppercase symbol, or "" when no company is loaded.
#
#   param(name, type, default, options=None) -> value
#       Declares a UI control; returns current value (slider/toggle/enum).
#
#   xbrl(concept, quarters_back=0) -> float
#       Normalized quarterly XBRL quantity relative to NOW.
#       Raises XbrlError when the prefetched series has no value for that quarter.
#
#   erp(quarters_back=0) -> float
#       Implied equity risk premium (decimal, e.g. 0.0418 = 4.18%) at NOW minus
#       quarters_back. Alias for macro('erp', quarters_back). Raises ErpError.
#
#   macro(name, quarters_back=0, country=None, industry=None, property_type=None) -> float
#       Damodaran macro lookup (decimal ratio). Raises MacroError when missing.
#       Temporal keys (quarters_back applies; filtered by NOW):
#         erp, risk_free, erp_cash_yield, erp_cf_yield_10y, erp_net_cash_yield,
#         erp_normalized_earnings, adjusted_risk_free, default_spread
#       Country keys (country='United States', etc.):
#         country_erp, country_crp, country_default_spread, country_cds
#       Industry keys (industry='Software (System & Application)', etc.):
#         beta, industry_beta_adj_cash, industry_de_ratio, industry_tax_rate,
#         industry_std_dev
#       REIT keys (property_type='R.E.I.T.', etc.):
#         reit_cap_rate, reit_roe, reit_cost_of_equity, reit_wacc, reit_ev_ic
#
#   prediction(concept, value, quarters_forward=1, unit=None, dimensions=None) -> float
#       Records a forward prediction (shown on Predictions tab).
#       quarters_forward: 1 = next quarter, 2 = two quarters ahead, etc.
#       dimensions: XBRL axis→member pairs, e.g. {'ProductOrServiceAxis': 'IPhoneMember'},
#       or list of 'Axis:Member' strings. None = unsegmented/consolidated.
#
#   derived(name, value, unit=None, label=None) -> value
#       Registers a named computed value for the current NOW run (shown on Predictions tab).
#       Last write wins when the same name is registered twice.

# AAPL resolves these us-gaap concepts (Revenues is an alias for revenue line)
REVENUE = 'RevenueFromContractWithCustomerExcludingAssessedTax'
NET_INCOME = 'NetIncomeLoss'
OPERATING_INCOME = 'OperatingIncomeLoss'
SHARES = 'WeightedAverageNumberOfSharesOutstandingBasic'

growth_rate = param('growth_rate', 'float', 0.05)
forecast_q = param('forecast_quarters', 'int', 8)
use_erp = param('use_erp', 'bool', True)
scenario = param('scenario', 'enum', 'base', options=['base', 'bull', 'bear'])
fixed_rate = param('fixed_discount_rate', 'float', 0.10)
beta = param('beta', 'float', 1.2)

SCENARIO = {'base': (1.0, 1.0), 'bull': (1.2, 0.95), 'bear': (0.8, 1.05)}
RISK_FREE = 0.04


def safe_xbrl(concept, quarters_back=0):
    try:
        return xbrl(concept, quarters_back=quarters_back)
    except XbrlError:
        return None


def safe_erp(quarters_back=0):
    try:
        return erp(quarters_back=quarters_back)
    except ErpError:
        return None


def fmt_usd(v):
    if v is None:
        return 'n/a'
    if abs(v) >= 1e9:
        return f"\${v / 1e9:.2f}B"
    if abs(v) >= 1e6:
        return f"\${v / 1e6:.1f}M"
    return f"\${v:,.0f}"


def fmt_pct(v):
    return f"{v * 100:.2f}%"


def yoy_growth(newer, older):
    if newer is not None and older is not None and older > 0:
        return (newer / older) - 1.0
    return None


def discount_rate(erp_now):
    if use_erp and erp_now is not None:
        return RISK_FREE + beta * erp_now
    return fixed_rate


if __name__ == "__main__":
    offsets = [8, 4, 0]
    rev_hist = [safe_xbrl(REVENUE, q) for q in offsets]
    ni_hist = [safe_xbrl(NET_INCOME, q) for q in offsets]
    op_hist = [safe_xbrl(OPERATING_INCOME, q) for q in offsets]
    shares_now = safe_xbrl(SHARES, 0)

    erp_now = safe_erp(0)
    rate = discount_rate(erp_now)
    g_mult, d_mult = SCENARIO.get(scenario, (1.0, 1.0))
    rate *= d_mult

    print(f"=== {scenario.upper()} DCF — {TICKER or '(no ticker)'} ===")
    print(f"As of:           {NOW.strftime('%Y-%m-%d')} (Q{(NOW.month - 1) // 3 + 1} {NOW.year})")
    print(f"Params:          growth={growth_rate:.1%}, forecast_q={forecast_q}, "
          f"use_erp={use_erp}, beta={beta:.2f}, fixed={fmt_pct(fixed_rate)}")
    if erp_now is not None:
        print(f"ERP (NOW):       {fmt_pct(erp_now)}")
    else:
        print(f"ERP (NOW):       n/a — using fixed discount rate")
    print(f"WACC:            {fmt_pct(rate)}  "
          f"({'ERP' if use_erp and erp_now is not None else 'fixed'} × {d_mult:.2f} scenario)")
    derived('wacc', rate, unit='ratio', label='WACC')
    if erp_now is not None:
        derived('erp', erp_now, unit='ratio', label='ERP')
    print()
    print("Quarter | Revenue      | Net Income   | Op Income    | NI/Rev")
    print("-" * 62)
    for off, rev, ni, op in zip(offsets, rev_hist, ni_hist, op_hist):
        label = 'NOW' if off == 0 else f"-{off}q"
        margin = (ni / rev) if rev and ni else None
        m_str = fmt_pct(margin) if margin is not None else 'n/a'
        print(f"{label:>7} | {fmt_usd(rev):>12} | {fmt_usd(ni):>12} | "
              f"{fmt_usd(op):>12} | {m_str}")

    usable_rev = [v for v in rev_hist if v is not None]
    if not usable_rev:
        print("\\nNo revenue history — sync ticker or pick another concept.")
    else:
        rev_0, rev_4, rev_8 = rev_hist[2], rev_hist[1], rev_hist[0]
        yoy = [g for g in (yoy_growth(rev_0, rev_4), yoy_growth(rev_4, rev_8)) if g is not None]
        hist_growth = sum(yoy) / len(yoy) if yoy else growth_rate
        annual_growth = (0.55 * hist_growth + 0.45 * growth_rate) * g_mult
        qtr_growth = (1 + annual_growth) ** 0.25 - 1

        margins = []
        for rev, ni in zip(rev_hist, ni_hist):
            if rev and ni and rev > 0:
                margins.append(ni / rev)
        fcf_margin = sum(margins) / len(margins) if margins else 0.24
        derived('fcf_margin', fcf_margin, unit='ratio', label='FCF margin')

        base_rev = rev_0 if rev_0 is not None else usable_rev[-1]
        if rev_0 is None:
            print("\\nRevenue not filed for NOW — forecasting from latest available quarter.")

        print(f"\\nHistorical YoY:  {fmt_pct(hist_growth)}  (avg of -4q/-8q same-quarter)")
        print(f"Blended growth:  {fmt_pct(annual_growth)} annual  ({fmt_pct(qtr_growth)} per quarter)")
        print(f"FCF proxy margin:{fmt_pct(fcf_margin)}  (avg NI/Revenue; FreeCashFlow unavailable)")
        print(f"\\nPredictions ({forecast_q}q forward @ WACC {fmt_pct(rate)}):")
        print("  Q     | Revenue      | FCF (NI proxy) | PV(FCF)")

        pv_ops = 0.0
        for q in range(1, int(forecast_q) + 1):
            projected = base_rev * (1 + qtr_growth) ** q
            fcf = projected * fcf_margin
            prediction(REVENUE, projected, quarters_forward=q, unit='USD')
            prediction(NET_INCOME, fcf, quarters_forward=q, unit='USD')
            pv = fcf / (1 + rate) ** (q / 4)
            pv_ops += pv
            print(f"  Q+{q:>2}  | {fmt_usd(projected):>12} | {fmt_usd(fcf):>14} | {fmt_usd(pv)}")

        terminal_g = min(annual_growth * 0.5, rate - 0.01)
        if terminal_g <= 0:
            terminal_g = rate * 0.25
        derived('terminal_growth', terminal_g, unit='ratio', label='Terminal growth')
        last_fcf = base_rev * (1 + qtr_growth) ** int(forecast_q) * fcf_margin
        tv = last_fcf * (1 + terminal_g) / (rate - terminal_g)
        pv_tv = tv / (1 + rate) ** (int(forecast_q) / 4)
        ev = pv_ops + pv_tv
        derived('enterprise_value', ev, unit='USD', label='Enterprise value')

        print(f"\\nPV (ops):        {fmt_usd(pv_ops)}")
        print(f"Terminal g:      {fmt_pct(terminal_g)}  |  TV={fmt_usd(tv)}  PV(TV)={fmt_usd(pv_tv)}")
        print(f"Enterprise val:  {fmt_usd(ev)}")
        if shares_now and shares_now > 0:
            implied = ev / shares_now
            derived('implied_price', implied, unit='USD/sh', label='Implied price')
            prediction(
                'ImpliedPricePerShare', implied, quarters_forward=int(forecast_q),
                unit='USD/sh',
            )
            print(f"Shares (basic):  {shares_now / 1e9:.2f}B  →  implied \${implied:.2f}/sh")
        else:
            print("Shares:          n/a — cannot compute per-share value")
`

export const DCF_STORAGE_PREFIX = 'catalyst-dcf-model'
/** Bump when the bundled showcase template changes materially. */
export const DCF_TEMPLATE_VERSION = 4

type StoredDcfModel = {
  code: string
  version?: number
}

export function dcfStorageKey(ticker?: string | null): string {
  return ticker ? `${DCF_STORAGE_PREFIX}:${ticker.toUpperCase()}` : DCF_STORAGE_PREFIX
}

/** True when saved code is the bundled AAPL DCF showcase (not a custom model). */
export function isShowcaseDcfTemplate(code: string): boolean {
  return (
    code.includes('Catalyst sandbox DCF') ||
    code.includes('aapl_dcf.py') ||
    code.includes('RevenueFromContractWithCustomerExcludingAssessedTax')
  )
}

/** Showcase templates must emit forward-only prediction quarters. */
export function hasForwardOnlyPredictionLoop(code: string): boolean {
  return /range\s*\(\s*1\s*,\s*int\s*\(\s*forecast_q\s*\)\s*\+\s*1\s*\)/.test(code)
}

function parseStored(raw: string): StoredDcfModel | null {
  try {
    const parsed: unknown = JSON.parse(raw)
    if (
      parsed &&
      typeof parsed === 'object' &&
      'code' in parsed &&
      typeof (parsed as StoredDcfModel).code === 'string'
    ) {
      return parsed as StoredDcfModel
    }
  } catch {
    /* legacy plain-string entry */
  }
  return null
}

function writeStored(code: string, ticker?: string | null): void {
  const payload: StoredDcfModel = { code, version: DCF_TEMPLATE_VERSION }
  localStorage.setItem(dcfStorageKey(ticker), JSON.stringify(payload))
}

function migrateStoredModel(stored: StoredDcfModel): string {
  const version = stored.version ?? 1
  if (
    isShowcaseDcfTemplate(stored.code) &&
    (version < DCF_TEMPLATE_VERSION || !hasForwardOnlyPredictionLoop(stored.code))
  ) {
    return DCF_TEMPLATE
  }
  return stored.code
}

export function loadDcfModel(ticker?: string | null): string {
  try {
    const raw = localStorage.getItem(dcfStorageKey(ticker))
    if (!raw) return DCF_TEMPLATE

    const stored = parseStored(raw)
    if (stored) {
      const migrated = migrateStoredModel(stored)
      if (migrated !== stored.code || (stored.version ?? 1) < DCF_TEMPLATE_VERSION) {
        writeStored(migrated, ticker)
      }
      return migrated
    }

    const legacy = raw
    if (isShowcaseDcfTemplate(legacy) && !hasForwardOnlyPredictionLoop(legacy)) {
      writeStored(DCF_TEMPLATE, ticker)
      return DCF_TEMPLATE
    }
    writeStored(legacy, ticker)
    return legacy
  } catch {
    /* localStorage unavailable */
  }
  return DCF_TEMPLATE
}

export function saveDcfModel(code: string, ticker?: string | null): void {
  try {
    writeStored(code, ticker)
  } catch {
    /* quota / private mode */
  }
}

export function clearDcfModel(ticker?: string | null): void {
  try {
    localStorage.removeItem(dcfStorageKey(ticker))
  } catch {
    /* localStorage unavailable */
  }
}
