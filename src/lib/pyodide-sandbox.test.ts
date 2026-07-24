import assert from 'node:assert/strict'
import { formatDerivedLabel, formatDerivedValue } from './model-derived.ts'
import { normalizeDerived, parseDerivedRaw } from './pyodide-sandbox.ts'

// parse array payload
{
  const raw = [
    { name: 'wacc', value: 0.085, unit: 'ratio', label: 'WACC' },
    { name: 'ev', value: 3.2e12, unit: 'USD' },
  ]
  assert.equal(parseDerivedRaw(raw).length, 2)
  assert.equal(normalizeDerived(raw).length, 2)
}

// parse dict payload (Python _DERIVED.values())
{
  const raw = {
    wacc: { name: 'wacc', value: 0.09, unit: 'ratio' },
    ev: { name: 'ev', value: 1e9, unit: 'USD' },
  }
  assert.equal(parseDerivedRaw(raw).length, 2)
}

// parse JSON string
{
  const json = JSON.stringify([{ name: 'beta', value: 1.2 }])
  assert.equal(parseDerivedRaw(json).length, 1)
}

// last write wins per name
{
  const raw = [
    { name: 'wacc', value: 0.08, unit: 'ratio' },
    { name: 'wacc', value: 0.085, unit: 'ratio', label: 'WACC' },
  ]
  const out = normalizeDerived(raw)
  assert.equal(out.length, 1)
  assert.equal(out[0].value, 0.085)
  assert.equal(out[0].label, 'WACC')
}

// stable sort by name
{
  const out = normalizeDerived([
    { name: 'z_last', value: 1 },
    { name: 'a_first', value: 2 },
  ])
  assert.deepEqual(out.map((d) => d.name), ['a_first', 'z_last'])
}

// formatting
{
  assert.equal(formatDerivedLabel({ name: 'wacc', value: 0.1, label: 'WACC' }), 'WACC')
  assert.equal(formatDerivedLabel({ name: 'fcf_margin', value: 0.2 }), 'fcf margin')
  assert.equal(formatDerivedValue({ name: 'wacc', value: 0.085, unit: 'ratio' }), '8.50%')
  assert.equal(formatDerivedValue({ name: 'ev', value: 3.2e12, unit: 'USD' }), '$3.20T')
  assert.equal(formatDerivedValue({ name: 'px', value: 187.42, unit: 'USD/sh' }), '$187.42')
  assert.equal(formatDerivedValue({ name: 'flag', value: true }), 'Yes')
  assert.equal(formatDerivedValue({ name: 'note', value: 'base case' }), 'base case')
}

console.log('derived variables capture/format: ok')
