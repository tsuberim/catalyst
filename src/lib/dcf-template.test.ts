import assert from 'node:assert/strict'
import {
  DCF_TEMPLATE,
  hasForwardOnlyPredictionLoop,
  isShowcaseDcfTemplate,
} from './dcf-template.ts'

assert.ok(isShowcaseDcfTemplate(DCF_TEMPLATE))
assert.ok(hasForwardOnlyPredictionLoop(DCF_TEMPLATE))
assert.ok(!DCF_TEMPLATE.includes("param('backtest_quarters'"))
assert.ok(DCF_TEMPLATE.includes("derived('wacc'"))
assert.ok(DCF_TEMPLATE.includes('macro(name'))

const staleBacktestLoop = `# aapl_dcf.py — Catalyst sandbox DCF
backtest_q = param('backtest_quarters', 'int', 4)
forecast_q = param('forecast_quarters', 'int', 8)
NET_INCOME = 'NetIncomeLoss'
for q in range(-int(backtest_q), int(forecast_q) + 1):
    prediction(NET_INCOME, 1.0, quarters_forward=q)
`
assert.ok(isShowcaseDcfTemplate(staleBacktestLoop))
assert.ok(!hasForwardOnlyPredictionLoop(staleBacktestLoop))

console.log('dcf-template migration markers: ok')
