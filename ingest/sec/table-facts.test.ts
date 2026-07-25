import assert from 'node:assert/strict'
import fs from 'node:fs'
import { isUnitTypeMismatch, quoteContainsMatchingCurrencyValue } from './chunk-facts.ts'
import { chunkMarkdown } from './markdown-chunks.ts'
import { extractDeterministicFacts, extractProseNumberFacts, extractTableFactsFromChunk } from './table-facts.ts'

{
  const chunk = {
    index: 125,
    startLine: 1,
    endLine: 10,
    headerPath: ['**Segment Operating Performance**'],
    text: `**Segment Operating Performance**

The following table shows net sales by reportable segment for 2025, 2024 and 2023 (dollars in millions):

|  | 2025 | Change | 2024 | Change | 2023 |
| --- | --- | --- | --- | --- | --- |
| Americas | $ 178,353 | 7 % | $ 167,045 | 3 % | $ 162,560 |
| Total net sales | $ 416,161 | 6 % | $ 391,035 | 2 % | $ 383,285 |`,
    embedText: '',
  }

  const facts = extractTableFactsFromChunk(chunk)
  assert.ok(facts.length >= 2, `expected >= 2 facts, got ${facts.length}`)
  const total = facts.find((f) => /total/i.test(f.statement))
  assert.ok(total, 'expected Total net sales fact')
  assert.equal(total!.value, 416161)
  assert.equal(total!.unit, 'USD millions')
  assert.equal(total!.period, 'FY2025')
  assert.match(total!.quote, /416,161/)
}

{
  const md = fs.readFileSync(
    'data/sec/filings/0000320193/000032019325000079/aapl-20250927.htm.v3.md',
    'utf8',
  )
  const chunks = await chunkMarkdown(md)
  const seg = chunks.find((c) => c.index === 125)!
  const facts = extractDeterministicFacts(seg)
  assert.ok(facts.length >= 5, `segment chunk should yield multiple facts: ${facts.length}`)
  assert.ok(facts.some((f) => f.statement.includes('Americas')))
  assert.ok(facts.some((f) => /total/i.test(f.statement)))
}

{
  const chunk = {
    index: 131,
    startLine: 1,
    endLine: 8,
    headerPath: ['**Products and Services Performance**'],
    text: `|  | 2025 | Change | 2024 |
| --- | --- | --- | --- |
| iPhone | $ 209,586 | 4 % | $ 200,583 |
| Percentage of total net sales | 7 % | | 7 % |`,
    embedText: '',
  }
  const facts = extractTableFactsFromChunk(chunk)
  const pct = facts.find((f) => /percentage/i.test(f.statement))
  assert.ok(pct, 'expected percentage row fact')
  assert.equal(pct!.unit, 'percent')
  assert.equal(pct!.value, 7)
  assert.ok(!facts.some((f) => /percentage/i.test(f.statement) && /USD/i.test(f.unit)))
}

{
  const quote = '| Americas | $ 178,353 | 7 % | $ 167,045 | 3 % | $ 162,560 |'
  assert.equal(quoteContainsMatchingCurrencyValue(quote, 178353, 'USD millions'), true)
  assert.equal(isUnitTypeMismatch('Americas net sales', 178353, 'USD millions', quote), false)
}

{
  const chunk = {
    index: 161,
    startLine: 1,
    endLine: 10,
    headerPath: ['**Index to Consolidated Financial Statements**'],
    text: `**Index to Consolidated Financial Statements**

| Page | Consolidated Statements of Operations |
| --- | --- |
| 29 | Consolidated Statements of Operations for the years ended September 27, 2025 |`,
    embedText: '',
  }
  assert.deepEqual(extractTableFactsFromChunk(chunk), [])
}

{
  const chunk = {
    index: 117,
    startLine: 1,
    endLine: 8,
    headerPath: ['**Stock Performance**'],
    text: `Comparison of cumulative total shareholder return assumes $100 was invested.

|  | September 2019 | September 2020 |
| --- | --- | --- |
| Apple Inc. | $ 100 | $ 132 |
| S&P 500 Index | $ 100 | $ 137 |`,
    embedText: '',
  }
  assert.deepEqual(extractTableFactsFromChunk(chunk), [])
}

{
  const chunk = {
    index: 115,
    startLine: 1,
    endLine: 12,
    headerPath: ['**Share Repurchases**'],
    text: `| Periods | Total Number of Shares Purchased | Average Price Paid Per Share |
| --- | --- | --- |
| June 29, 2025 to August 2, 2025: |  |  |  |
| Open market and privately negotiated purchases | 33,265 | $ 210.43 |
| August 3, 2025 to August 30, 2025: |  |  |  |
| Open market and privately negotiated purchases | 28,986 | $ 224.25 |
| Total | 89,498 | $ 99,779 |`,
    embedText: '',
  }
  const facts = extractTableFactsFromChunk(chunk)
  const june = facts.find((f) => f.unit === 'shares' && f.value === 33265)
  assert.ok(june, 'expected share count fact')
  assert.equal(june!.period, '2025-06-29/2025-08-02')
  const aug = facts.find((f) => f.unit === 'shares' && f.value === 28986)
  assert.ok(aug?.period, 'expected period on second tranche')
  assert.notEqual(june!.period, aug!.period)
  const total = facts.find((f) => /total/i.test(f.statement) && f.unit === 'shares')
  assert.equal(total?.period, '2025-06-29/2025-08-30')
  const junePrice = facts.find((f) => f.value === 210.43)
  assert.ok(junePrice, 'expected per-share price fact')
  assert.equal(junePrice!.unit, 'USD per share')
  assert.ok(!facts.some((f) => f.value === 99779), 'should not extract total dollar spend as per share')
}

{
  const chunk = {
    index: 218,
    startLine: 1,
    endLine: 10,
    headerPath: [],
    text: `The future principal payments for the Company's Notes as of September 27, 2025, are as follows (in millions):
| 2026 | $ |
| --- | --- |
| 2027 | 10,078 |
| 2028 | 9,300 |`,
    embedText: '',
  }
  const facts = extractTableFactsFromChunk(chunk)
  const y2027 = facts.find((f) => f.statement.includes('2027'))
  assert.ok(y2027, 'expected 2027 maturity fact')
  assert.equal(y2027!.value, 10078)
  assert.notEqual(y2027!.value, 2027)
}

{
  const text = `(1) On May 2, 2024, the Company announced a program to repurchase up to $110 billion of the Company's common stock. During the fourth quarter of 2025, the Company utilized the final $19.8 billion under the May 2024 program. On May 1, 2025, the Company announced an additional program to repurchase up to $100 billion of the Company's common stock. As of September 27, 2025, $221 million of the May 2025 program had been utilized.`
  const facts = extractProseNumberFacts(text)
  const auth110 = facts.find((f) => f.value === 110 && f.unit === 'USD billions')
  const auth100 = facts.find((f) => f.value === 100 && f.unit === 'USD billions')
  assert.ok(auth110, 'expected May 2024 authorization')
  assert.ok(auth100, 'expected May 2025 authorization')
  assert.match(auth110!.statement, /May 2024/)
  assert.match(auth100!.statement, /May 2025/)
  assert.equal(auth110!.period, 'FY2024')
  assert.equal(auth100!.period, 'FY2025')
  assert.notEqual(auth110!.statement, auth100!.statement)
  const util198 = facts.find((f) => f.value === 19.8)
  assert.ok(util198, 'expected utilization fact')
  assert.match(util198!.statement, /May 2024/)
  assert.equal(util198!.period, 'FY2025-Q4')
  const util221 = facts.find((f) => f.value === 221 && f.unit === 'USD millions')
  assert.ok(util221, 'expected May 2025 utilization')
  assert.match(util221!.statement, /May 2025/)
}

{
  const chunk = {
    index: 187,
    startLine: 1,
    endLine: 12,
    headerPath: ['**Note 3 – Earnings Per Share**'],
    text: `The following table shows basic and diluted earnings per share for 2025, 2024 and 2023 (net income in millions and shares in thousands):

|  | 2025 | 2024 | 2023 |
| --- | --- | --- | --- |
| Net income | $ 112,010 | $ 93,736 | $ 96,995 |
| Weighted-average basic shares outstanding | 14,948,500 | 15,343,783 | 15,744,231 |
| Basic earnings per share | $ 7.49 | $ 6.11 | $ 6.16 |`,
    embedText: '',
  }
  const facts = extractTableFactsFromChunk(chunk)
  const eps = facts.find((f) => /basic earnings per share/i.test(f.statement))
  assert.equal(eps!.unit, 'USD per share')
  assert.equal(eps!.value, 7.49)
  const shares = facts.find((f) => /weighted-average basic shares/i.test(f.statement))
  assert.equal(shares!.unit, 'shares (thousands)')
  assert.equal(shares!.value, 14948500)
}

{
  const chunk = {
    index: 196,
    startLine: 1,
    endLine: 8,
    headerPath: [],
    text: `notional amounts (in millions):

|  | 2025 | 2024 |
| --- | --- | --- |
| Foreign exchange contracts | $ 62,647 | $ 64,069 |`,
    embedText: '',
  }
  const facts = extractTableFactsFromChunk(chunk)
  assert.ok(facts.length >= 1)
  assert.equal(facts[0]!.unit, 'USD millions')
  assert.equal(facts[0]!.value, 62647)
  assert.ok(!facts.some((f) => f.value === 2024 || f.value === 2025))
}

{
  const chunk = {
    index: 223,
    startLine: 1,
    endLine: 8,
    headerPath: ['**Restricted Stock Units**'],
    text: `|  | Number of RSUs (in thousands) | Weighted-Average Grant-Date Fair Value Per RSU |
| --- | --- | --- |
| RSUs granted | 73,466 | $ 226.68 |`,
    embedText: '',
  }
  const facts = extractTableFactsFromChunk(chunk)
  const count = facts.find((f) => f.unit.startsWith('shares'))
  const fv = facts.find((f) => f.unit === 'USD per share')
  assert.ok(count)
  assert.ok(fv)
  assert.equal(count!.value, 73466)
  assert.equal(fv!.value, 226.68)
}

{
  const chunk = {
    index: 3,
    startLine: 1,
    endLine: 8,
    headerPath: [],
    text: `Securities registered pursuant to Section 12(b) of the Act:
| Title of each class | Trading symbol(s) | Name of each exchange on which registered |
| --- | --- | --- |
| 1.625% Notes due 2026 | — | The Nasdaq Stock Market LLC |`,
    embedText: '',
  }
  assert.deepEqual(extractTableFactsFromChunk(chunk), [])
}

{
  const chunk = {
    index: 217,
    startLine: 1,
    endLine: 8,
    headerPath: [],
    text: `|  | Maturities (calendar year) | 2025 — Amount (in millions) | Effective Interest Rate | 2024 — Amount (in millions) | Effective Interest Rate |
| --- | --- | --- | --- | --- | --- |
| Total term debt principal |  | 91,281 |  | 97,341 |  |`,
    embedText: '',
  }
  const facts = extractTableFactsFromChunk(chunk)
  const total = facts.find((f) => /total term debt principal/i.test(f.statement))
  assert.ok(total)
  assert.equal(total!.value, 91281)
  assert.equal(total!.unit, 'USD millions')
}

console.log('table-facts: ok')
