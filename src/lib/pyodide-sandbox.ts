import type { PyodideInterface } from 'pyodide'
import type {
  ErpSnapshot,
  ModelDerived,
  ModelParamDef,
  ModelParamValues,
  ModelPrediction,
} from '@/lib/types'
import { snapshotToPythonDict, type MacroPythonTables, type XbrlSnapshot } from '@/lib/model-sandbox'

const SANDBOX_PREAMBLE = `
from datetime import datetime
import json

class XbrlError(Exception):
    pass

class ErpError(Exception):
    pass

class MacroError(Exception):
    pass

_XBRL_SERIES = json.loads(__XBRL_JSON__)
_ERP_SERIES = json.loads(__ERP_JSON__)
_COUNTRY_RISK = json.loads(__COUNTRY_RISK_JSON__)
_INDUSTRY_BETAS = json.loads(__INDUSTRY_BETAS_JSON__)
_REIT_CAP_RATES = json.loads(__REIT_CAP_RATES_JSON__)
_PARAM_OVERRIDES = json.loads(__PARAM_JSON__)
_PARAM_SPECS = []
_PREDICTIONS = []
_DERIVED = {}

_MACRO_TEMPORAL = {
    "erp": "erp",
    "erp_adj_payout": "erp",
    "risk_free": "risk_free",
    "erp_cash_yield": "erp_cash_yield",
    "erp_cf_yield_10y": "erp_cf_yield_10y",
    "erp_net_cash_yield": "erp_net_cash_yield",
    "erp_normalized_earnings": "erp_normalized_earnings",
    "adjusted_risk_free": "adjusted_risk_free",
    "default_spread": "default_spread",
}

_MACRO_COUNTRY = {
    "country_erp": "country_erp",
    "country_crp": "country_crp",
    "country_default_spread": "default_spread",
    "country_cds": "cds_spread",
}

_MACRO_INDUSTRY = {
    "beta": "beta",
    "industry_beta": "beta",
    "industry_beta_adj_cash": "beta_adj_cash",
    "industry_de_ratio": "de_ratio",
    "industry_tax_rate": "tax_rate",
    "industry_std_dev": "std_dev_equity",
}

_MACRO_REIT = {
    "reit_cap_rate": "cap_rate",
    "reit_roe": "roe",
    "reit_cost_of_equity": "cost_of_equity",
    "reit_wacc": "cost_of_capital",
    "reit_ev_ic": "ev_invested_capital",
}

def _quarter_of(dt):
    return (dt.month - 1) // 3 + 1

def _quarter_end(year, quarter):
    month = quarter * 3
    day = __import__("calendar").monthrange(year, month)[1]
    return datetime(year, month, day, 12, 0, 0)

def _snap_quarter_end(dt):
    return _quarter_end(dt.year, _quarter_of(dt))

def _add_quarters(dt, count):
    q = _quarter_of(dt)
    y = dt.year
    total = y * 4 + (q - 1) + count
    year = total // 4
    quarter = ((total % 4) + 4) % 4 + 1
    return _quarter_end(year, quarter)

def _quarter_label(quarters_back):
    if quarters_back == 0:
        return "NOW"
    return f"Q-{quarters_back}"

def _row_as_of(row):
    if "as_of" in row:
        return datetime.fromisoformat(row["as_of"] + "T12:00:00")
    return _quarter_end(row["year"], row["quarter"])

def _resolve_series(concept):
    if concept in _XBRL_SERIES:
        return concept, _XBRL_SERIES[concept]
    key = concept.lower()
    if key in _XBRL_SERIES:
        return concept, _XBRL_SERIES[key]
    local = concept.split(":", 1)[-1]
    if local in _XBRL_SERIES:
        return local, _XBRL_SERIES[local]
    if local.lower() in _XBRL_SERIES:
        return local, _XBRL_SERIES[local.lower()]
    return concept, None

def xbrl(concept, quarters_back=0):
    """Return normalized XBRL quantity for concept at quarters_back from NOW."""
    label, series = _resolve_series(concept)
    if not series:
        raise XbrlError(f"no prefetched series for {concept!r}")
    target = _add_quarters(_snap_quarter_end(NOW), -quarters_back)
    target_key = (target.year, _quarter_of(target))
    q_label = _quarter_label(quarters_back)
    for row in reversed(series):
        if row["year"] == target_key[0] and row["quarter"] == target_key[1]:
            return float(row["value"])
    target_iso = target.strftime("%Y-%m-%d")
    latest_before = None
    for row in series:
        if row["end_date"] > target_iso:
            continue
        if latest_before is None or row["end_date"] > latest_before[0]:
            latest_before = (row["end_date"], float(row["value"]))
    if latest_before:
        return latest_before[1]
    raise XbrlError(
        f"no fact for {label!r} at {q_label} ({target.year}-Q{_quarter_of(target)})"
    )

def _lookup_temporal(field, quarters_back=0):
    if not _ERP_SERIES:
        raise MacroError("macro ERP not loaded — run: npm run macro -- sync")
    target = _add_quarters(_snap_quarter_end(NOW), -quarters_back)
    target_key = (target.year, _quarter_of(target))
    q_label = _quarter_label(quarters_back)
    for row in reversed(_ERP_SERIES):
        as_of = _row_as_of(row)
        if (
            row["year"] == target_key[0]
            and row["quarter"] == target_key[1]
            and as_of <= target
        ):
            if field not in row:
                raise MacroError(f"no {field!r} on ERP row for {q_label}")
            return float(row[field])
    latest_before = None
    for row in _ERP_SERIES:
        as_of = _row_as_of(row)
        if as_of <= target and field in row:
            if latest_before is None or as_of > latest_before[0]:
                latest_before = (as_of, float(row[field]))
    if latest_before:
        return latest_before[1]
    raise MacroError(
        f"no {field!r} on or before {q_label} ({target.year}-Q{_quarter_of(target)})"
    )

def _find_row(rows, dim_key, dim_value):
    needle = str(dim_value).strip().lower()
    if not needle:
        return None
    for row in rows:
        if str(row.get(dim_key, "")).strip().lower() == needle:
            return row
    for row in rows:
        if needle in str(row.get(dim_key, "")).strip().lower():
            return row
    return None

def macro(name, quarters_back=0, country=None, industry=None, property_type=None):
    """Look up Damodaran macro data by name. Returns decimal ratio unless noted."""
    key = str(name).strip().lower()
    if key in _MACRO_TEMPORAL:
        return _lookup_temporal(_MACRO_TEMPORAL[key], quarters_back)
    if key in _MACRO_COUNTRY:
        if not country:
            raise MacroError(f"macro({name!r}) requires country='...'")
        row = _find_row(_COUNTRY_RISK, "country", country)
        if not row:
            raise MacroError(f"no country risk row for {country!r}")
        field = _MACRO_COUNTRY[key]
        value = row.get(field)
        if value is None:
            raise MacroError(f"no {field!r} for country {country!r}")
        return float(value)
    if key in _MACRO_INDUSTRY:
        if not industry:
            raise MacroError(f"macro({name!r}) requires industry='...'")
        row = _find_row(_INDUSTRY_BETAS, "industry", industry)
        if not row:
            raise MacroError(f"no industry beta row for {industry!r}")
        field = _MACRO_INDUSTRY[key]
        value = row.get(field)
        if value is None:
            raise MacroError(f"no {field!r} for industry {industry!r}")
        return float(value)
    if key in _MACRO_REIT:
        if not property_type:
            raise MacroError(f"macro({name!r}) requires property_type='...'")
        row = _find_row(_REIT_CAP_RATES, "property_type", property_type)
        if not row:
            raise MacroError(f"no REIT cap rate row for {property_type!r}")
        field = _MACRO_REIT[key]
        value = row.get(field)
        if value is None:
            raise MacroError(f"no {field!r} for property type {property_type!r}")
        return float(value)
    raise MacroError(f"unknown macro key {name!r}")

def erp(quarters_back=0):
    """Return implied ERP (decimal, e.g. 0.0418) at quarters_back from NOW."""
    try:
        return macro("erp", quarters_back=quarters_back)
    except MacroError as exc:
        raise ErpError(str(exc)) from exc

def param(name, typ, default, options=None):
    """Declare a model parameter; returns current value (override or default)."""
    spec = {"name": name, "type": typ, "default": default}
    if typ == "enum":
        if not options:
            raise ValueError(f"enum param {name!r} requires options=[...]")
        opts = list(options)
        spec["options"] = opts
        if default not in opts:
            default = opts[0]
            spec["default"] = default
    _PARAM_SPECS.append(spec)
    if name in _PARAM_OVERRIDES:
        val = _PARAM_OVERRIDES[name]
        if typ == "enum" and val not in spec.get("options", []):
            return default
        if typ == "int":
            return int(val)
        if typ in ("float", "number"):
            return float(val)
        if typ == "bool":
            return bool(val)
        return val
    if typ == "int":
        return int(default)
    return default

def _is_xbrl_axis(name):
    local = str(name).split(":", 1)[-1]
    return local.endswith("Axis")

def prediction(concept, value, quarters_forward=1, unit=None, dimensions=None):
    """Record a forward prediction; returns value for chaining.

    dimensions: XBRL axis→member pairs (e.g. {'ProductOrServiceAxis': 'IPhoneMember'}),
    or list of 'Axis:Member' strings. None = unsegmented/consolidated.
    Non-XBRL keys (e.g. scenario tags) are ignored.
    """
    dims = {}
    if dimensions is not None:
        if isinstance(dimensions, dict):
            for k, v in dimensions.items():
                if _is_xbrl_axis(k):
                    dims[str(k)] = str(v)
        elif isinstance(dimensions, (list, tuple)):
            for item in dimensions:
                text = str(item)
                if ":" in text:
                    axis, member = text.split(":", 1)
                    axis = axis.strip()
                    if _is_xbrl_axis(axis):
                        dims[axis] = member.strip()
    entry = {
        "concept": concept,
        "quarters_forward": int(quarters_forward),
        "value": float(value),
        "unit": unit,
    }
    if dims:
        entry["dimensions"] = dims
    _PREDICTIONS.append(entry)
    return float(value)

def derived(name, value, unit=None, label=None):
    """Register a named computed value for the UI; last write wins per name."""
    entry = {"name": str(name), "value": value}
    if unit is not None:
        entry["unit"] = unit
    if label is not None:
        entry["label"] = label
    _DERIVED[str(name)] = entry
    return value
`

export async function injectSandbox(
  pyodide: PyodideInterface,
  opts: {
    now: Date
    ticker?: string | null
    xbrlSnapshot: XbrlSnapshot
    erpSeries: Record<string, unknown>[]
    macroTables: MacroPythonTables
    erpSnapshot: ErpSnapshot
    paramValues?: ModelParamValues
  },
): Promise<void> {
  const iso = formatNowForPython(opts.now)
  const xbrlJson = JSON.stringify(snapshotToPythonDict(opts.xbrlSnapshot, opts.now))
  const erpJson = JSON.stringify(opts.erpSeries)
  const countryRiskJson = JSON.stringify(opts.macroTables.countryRisk)
  const industryBetasJson = JSON.stringify(opts.macroTables.industryBetas)
  const reitCapRatesJson = JSON.stringify(opts.macroTables.reitCapRates)
  const paramJson = JSON.stringify(opts.paramValues ?? {})
  const ticker = opts.ticker ?? ''

  const globals = pyodide.globals
  await pyodide.runPythonAsync(`
from datetime import datetime
NOW = datetime.fromisoformat(${JSON.stringify(iso)})
TICKER = ${JSON.stringify(ticker)}
__XBRL_JSON__ = ${JSON.stringify(xbrlJson)}
__ERP_JSON__ = ${JSON.stringify(erpJson)}
__COUNTRY_RISK_JSON__ = ${JSON.stringify(countryRiskJson)}
__INDUSTRY_BETAS_JSON__ = ${JSON.stringify(industryBetasJson)}
__REIT_CAP_RATES_JSON__ = ${JSON.stringify(reitCapRatesJson)}
__PARAM_JSON__ = ${JSON.stringify(paramJson)}
`, { globals })
  await pyodide.runPythonAsync(SANDBOX_PREAMBLE, { globals })
}

type RawPrediction = {
  concept: string
  quarters_forward: number
  value: number
  unit?: string | null
  dimensions?: Record<string, string> | null
}

function parsePredictionsRaw(raw: unknown): RawPrediction[] {
  if (Array.isArray(raw)) return raw as RawPrediction[]
  const text = String(raw ?? '[]').trim()
  if (!text) return []
  const parsed: unknown = JSON.parse(text)
  return Array.isArray(parsed) ? (parsed as RawPrediction[]) : []
}

export async function collectPredictions(
  pyodide: PyodideInterface,
): Promise<ModelPrediction[]> {
  const raw = await pyodide.runPythonAsync(
    `
import json
json.dumps(list(globals().get("_PREDICTIONS", [])))
`,
    { globals: pyodide.globals },
  )
  return parsePredictionsRaw(raw).map((p) => ({
    concept: p.concept,
    quartersForward: p.quarters_forward,
    value: p.value,
    unit: p.unit ?? null,
    ...(p.dimensions && Object.keys(p.dimensions).length
      ? { dimensions: p.dimensions }
      : {}),
  }))
}

type RawDerived = {
  name: string
  label?: string | null
  value: number | string | boolean
  unit?: string | null
}

export function parseDerivedRaw(raw: unknown): RawDerived[] {
  if (Array.isArray(raw)) return raw as RawDerived[]
  if (raw && typeof raw === 'object') {
    const values = Object.values(raw as Record<string, RawDerived>)
    if (values.length && values.every((v) => v && typeof v === 'object' && 'name' in v)) {
      return values
    }
  }
  const text = String(raw ?? '[]').trim()
  if (!text || text === '[object Object]') return []
  const parsed: unknown = JSON.parse(text)
  if (Array.isArray(parsed)) return parsed as RawDerived[]
  if (parsed && typeof parsed === 'object') {
    return Object.values(parsed as Record<string, RawDerived>)
  }
  return []
}

export function normalizeDerived(raw: RawDerived[]): ModelDerived[] {
  const byName = new Map<string, ModelDerived>()
  for (const item of raw) {
    if (!item?.name) continue
    byName.set(item.name, {
      name: item.name,
      value: item.value,
      ...(item.label ? { label: item.label } : {}),
      ...(item.unit != null ? { unit: item.unit } : {}),
    })
  }
  return [...byName.values()].sort((a, b) => a.name.localeCompare(b.name))
}

export async function collectDerived(pyodide: PyodideInterface): Promise<ModelDerived[]> {
  const raw = await pyodide.runPythonAsync(
    `
import json
_derived = globals().get("_DERIVED", {})
json.dumps(sorted(_derived.values(), key=lambda e: e.get("name", "")))
`,
    { globals: pyodide.globals },
  )
  return normalizeDerived(parseDerivedRaw(raw))
}

export async function collectParams(pyodide: PyodideInterface): Promise<ModelParamDef[]> {
  const raw = await pyodide.runPythonAsync(
    `
import json
json.dumps(list(globals().get("_PARAM_SPECS", [])))
`,
    { globals: pyodide.globals },
  )
  const parsed = JSON.parse(String(raw)) as Array<{
    name: string
    type: ModelParamDef['type']
    default: number | boolean | string
    options?: string[]
  }>
  return parsed.map((p) => ({
    name: p.name,
    type: p.type,
    default: p.default,
    ...(p.options ? { options: p.options } : {}),
  }))
}

function formatNowForPython(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
}
