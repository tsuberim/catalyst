import assert from 'node:assert/strict'
import { quoteHighlightProbes } from './report-highlight.ts'

{
  const probes = quoteHighlightProbes(
    '| Open market and privately negotiated purchases | 33,265 | $ 210.43 |',
  )
  assert.ok(probes.includes('Open market and privately negotiated purchases'))
  assert.ok(probes.some((p) => p.includes('33,265')))
}

{
  const probes = quoteHighlightProbes('repurchase up to $110 billion')
  assert.ok(probes.includes('repurchase up to $110 billion'))
  assert.ok(probes.some((p) => p.includes('$110')))
}

{
  const probes = quoteHighlightProbes('(1) On May 2, 2024, the Company announced')
  assert.ok(probes.some((p) => p.startsWith('On May')))
}

console.log('report-highlight: ok')
