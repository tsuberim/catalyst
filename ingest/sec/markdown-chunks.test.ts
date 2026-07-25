import assert from 'node:assert/strict'
import {
  absorbLabelOnlyChunks,
  bodyCharCount,
  chunkMarkdown,
  chunkTableText,
  countBodySentences,
  groupTableDataRows,
  isAmountFragmentStart,
  isLabelOnlyBody,
  isLabelOnlyTableRow,
  isSmallChunkBody,
  mergeSmallChunks,
  sectionMarkersFromText,
  splitSentences,
} from './markdown-chunks.ts'

const sample = `# Part I

Preamble under part one with enough text to identify this section.

## Item 1

Revenue grew steadily across all segments during the quarter.

### Revenue detail

${'Line of detailed revenue analysis. '.repeat(80)}

## Item 2

Risk factors remain manageable.

# Part II

Second part introduction.
`

{
  const chunks = await chunkMarkdown(sample, { maxChunkSize: 500, overlap: 80 })

  assert.ok(chunks.length > 1, 'large section should produce multiple chunks')

  const revenueChunk = chunks.find(
    (chunk) =>
      chunk.headerPath.includes('### Revenue detail') &&
      chunk.text.includes('Line of detailed revenue analysis'),
  )
  assert.ok(revenueChunk, 'expected chunk under Item 1')
  assert.deepEqual(revenueChunk.headerPath, ['# Part I', '## Item 1', '### Revenue detail'])
  assert.match(revenueChunk.embedText, /^Part I › Item 1 › Revenue detail/)
  assert.ok(revenueChunk.embedText.includes('Line of detailed revenue analysis'))

  const item2Chunk = chunks.find((chunk) =>
    chunk.text.includes('Risk factors remain manageable'),
  )
  assert.ok(item2Chunk)
  assert.deepEqual(item2Chunk.headerPath, ['# Part I', '## Item 2'])
  assert.match(item2Chunk.embedText, /^Part I › Item 2/)

  for (let i = 1; i < chunks.length; i++) {
    const prev = chunks[i - 1]
    const curr = chunks[i]
    assert.ok(curr.startLine >= prev.startLine, 'chunks should be ordered by line')
  }

  const longChunks = chunks.filter(
    (chunk) =>
      chunk.headerPath.includes('### Revenue detail') &&
      chunk.text.includes('Line of detailed revenue analysis'),
  )
  assert.ok(longChunks.length > 1, 'long section should sub-split')
  const firstBody = longChunks[0].text.trim()
  const secondBody = longChunks[1].text.trim()
  const tail = firstBody.slice(-Math.min(120, firstBody.length))
  assert.ok(
    secondBody.includes(tail.slice(0, 24).trim()),
    'adjacent sub-chunks should share overlapping text',
  )
}

{
  const rows = Array.from(
    { length: 40 },
    (_, i) => `| Region ${i} | ${100 + i}.5 | ${90 + i}.2 |`,
  )
  const tableMarkdown = `# Segment revenue

${'Intro paragraph about segments. '.repeat(30)}

| Segment | FY2024 | FY2023 |
| --- | --- | --- |
| Americas | 125.4 | 118.0 |
| Europe | 98.2 | 95.1 |
${rows.join('\n')}
`

  const chunks = await chunkMarkdown(tableMarkdown, { maxChunkSize: 400, overlap: 0 })
  assert.ok(chunks.length > 1, 'large table section should produce multiple chunks')

  for (const chunk of chunks) {
    for (const line of chunk.text.split('\n')) {
      const trimmed = line.trim()
      if (!/^\|/.test(trimmed) || /^\|[\s|:-]+\|$/.test(trimmed)) continue
      if (/^\|\s*Segment\s*\|/i.test(trimmed)) continue

      const cells = trimmed.split('|').map((cell) => cell.trim()).filter(Boolean)
      if (cells.length < 2) continue

      assert.match(
        cells[cells.length - 1],
        /\d/,
        `table data row should include numeric value: ${line}`,
      )
    }
  }

  const americasChunks = chunks.filter((chunk) => chunk.text.includes('Americas'))
  assert.ok(americasChunks.length >= 1, 'expected chunk containing Americas row')
  for (const chunk of americasChunks) {
    assert.match(chunk.text, /\|\s*Americas\s*\|\s*125\.4\s*\|/)
    assert.match(chunk.text, /\|\s*Segment\s*\|/)
  }

  const badPartial = chunks.some((chunk) => /\|\s*Americas\s*\|\s*$/.test(chunk.text))
  assert.equal(badPartial, false, 'no chunk should end with Americas label only')
}

{
  const parts = chunkTableText(
    '| Segment | FY2024 |\n| --- | --- |\n| Americas | 125.4 |\n| Europe | 98.2 |',
    60,
  )
  assert.ok(parts.length > 1, 'small max size should split table by rows')
  for (const part of parts) {
    assert.match(part, /\|\s*Segment\s*\|/)
    assert.match(part, /\|\s*---\s*\|/)
    for (const line of part.split('\n')) {
      if (/^\|\s*Americas\s*\|/.test(line.trim())) {
        assert.match(line, /125\.4/)
      }
      if (/^\|\s*Europe\s*\|/.test(line.trim())) {
        assert.match(line, /98\.2/)
      }
    }
  }
}

{
  const riskMarkdown = `# Risk Factors

## Cybersecurity risks

Our business depends on complex information technology systems. Failure to maintain adequate security measures could result in unauthorized access, data breaches, or other security incidents interfering with customer transactions and damaging our reputation.

## Regulatory risks

We are subject to government investigations, audits, and inquiries from regulatory authorities from time to time.

## Investment requirements

### Substantial investment required

Substantial investment is required to develop and maintain our platform infrastructure.

## Authentication

We require multifactor authentication for all employees accessing production systems and customer data.
`

  const chunks = await chunkMarkdown(riskMarkdown, { maxChunkSize: 180, overlap: 40 })

  const fragmentOnly = chunks.filter((chunk) => {
    const body = chunk.text.replace(/^#{1,6}\s+.+$/gm, '').trim()
    return (
      body === 'interfering with customer transactions' ||
      body === 'government investigations' ||
      (body.startsWith('Substantial investment required') && body.length < 80)
    )
  })
  assert.equal(fragmentOnly.length, 0, 'should not emit standalone fragment chunks')

  const mfaChunk = chunks.find((chunk) => chunk.text.includes('multifactor authentication'))
  assert.ok(mfaChunk, 'expected chunk with full MFA sentence')
  assert.ok(
    countBodySentences(mfaChunk.text) >= 1,
    'MFA chunk should contain at least one complete sentence',
  )
  assert.ok(
    mfaChunk.text.includes('We require multifactor authentication'),
    'MFA chunk should preserve full sentence',
  )

  for (const chunk of chunks) {
    const body = chunk.text.replace(/^#{1,6}\s+.+$/gm, '').trim()
    if (!body) continue
    if (body.length < 80) {
      assert.ok(
        /\d/.test(body) || countBodySentences(body) >= 2,
        `tiny chunk should have numbers or multiple sentences: ${body.slice(0, 60)}`,
      )
    }
  }
}

{
  assert.equal(isSmallChunkBody('government investigations'), true)
  assert.equal(isSmallChunkBody('interfering with customer transactions'), true)
  assert.equal(
    isSmallChunkBody(
      'We require multifactor authentication for all employees accessing production systems.',
    ),
    false,
  )

  const merged = mergeSmallChunks(
    [
      {
        startLine: 1,
        endLine: 1,
        text: 'government investigations',
        headerPath: ['## Regulatory risks'],
      },
      {
        startLine: 2,
        endLine: 3,
        text: 'We are subject to government investigations, audits, and inquiries from regulatory authorities.',
        headerPath: ['## Regulatory risks'],
      },
    ],
    500,
  )
  assert.equal(merged.length, 1)
  assert.ok(bodyCharCount(merged[0].text) >= 80)
  assert.ok(merged[0].text.includes('government investigations'))
  assert.ok(merged[0].text.includes('regulatory authorities'))
}

{
  assert.equal(isAmountFragmentStart('$10.6 billion, if recognized, would impact'), true)
  assert.equal(isAmountFragmentStart('of which $10.6 billion, if recognized'), true)
  assert.equal(
    isAmountFragmentStart(
      'As of September 27, 2025, gross unrecognized tax benefits was $23.2 billion.',
    ),
    false,
  )

  const markers = sectionMarkersFromText(
    '**Note 7 – Income Taxes**\n\n**Uncertain Tax Positions**\n\nSome body text.',
  )
  assert.deepEqual(markers, ['**Note 7 – Income Taxes**', '**Uncertain Tax Positions**'])

  const tableMarkers = sectionMarkersFromText('|  | Uncertain Tax Positions |\n| --- | --- |')
  assert.deepEqual(tableMarkers, ['Uncertain Tax Positions'])

  const taxMarkdown = `**Note 7 – Income Taxes**

**Uncertain Tax Positions**

As of September 27, 2025, the total amount of gross unrecognized tax benefits was $ 23.2 billion, of which $ 10.6 billion, if recognized, would impact the Company's effective tax rate.

**Critical Audit Matter**

|  | Uncertain Tax Positions |
| --- | --- |
| Description of the Matter | As of September 27, 2025, the total amount of gross unrecognized tax benefits was $23.2 billion, of which $10.6 billion, if recognized, would impact the Company's effective tax rate. |

How We Addressed the Matter in Our Audit We tested controls relating to uncertain tax positions.
`

  const chunks = await chunkMarkdown(taxMarkdown, { maxChunkSize: 600, overlap: 40 })
  const uncertainChunks = chunks.filter((c) =>
    c.text.includes('gross unrecognized tax benefits was'),
  )
  assert.ok(uncertainChunks.length >= 1, 'expected chunk with unrecognized tax benefits')
  for (const chunk of uncertainChunks) {
    assert.ok(
      chunk.headerPath.some((h) => /Uncertain Tax Positions|Note 7|Critical Audit Matter/i.test(h)),
      `chunk should carry section header: ${JSON.stringify(chunk.headerPath)}`,
    )
    assert.ok(
      !/^\$[\d,.]+\s+billion, if recognized/i.test(
        chunk.text.replace(/^#{1,6}\s+.+$/gm, '').trim(),
      ),
      'chunk body should not start with amount-only fragment',
    )
  }

  const auditChunk = chunks.find((c) => c.text.includes('How We Addressed the Matter'))
  assert.ok(auditChunk, 'expected audit response chunk')
  assert.ok(
    auditChunk!.headerPath.some((h) => /Uncertain Tax Positions/i.test(h)),
    'audit chunk should inherit Uncertain Tax Positions header',
  )

  const parts = splitSentences(
    'Gross benefits were $23.2 billion. $10.6 billion, if recognized, would impact the rate.',
  )
  assert.equal(parts.length, 2)
}

{
  assert.equal(isLabelOnlyTableRow('| U.S. Treasury securities |'), true)
  assert.equal(isLabelOnlyTableRow('|  | U.S. Treasury securities |'), true)
  assert.equal(isLabelOnlyTableRow('| U.S. Treasury securities | 12,345 |'), false)

  const groups = groupTableDataRows([
    '|  | U.S. Treasury securities |',
    '| Fair value | $ 12,345 |',
    '|  | Corporate bonds |',
    '| Amortized cost | 8,901 |',
  ])
  assert.equal(groups.length, 2)
  assert.ok(groups[0].some((row) => row.includes('Treasury')))
  assert.ok(groups[0].some((row) => row.includes('12,345')))
  assert.ok(groups[1].some((row) => row.includes('bonds')))
  assert.ok(groups[1].some((row) => row.includes('8,901')))

  assert.equal(isLabelOnlyBody('U.S. Treasury securities'), true)
  assert.equal(isLabelOnlyBody('| U.S. Treasury securities |'), true)

  const investmentsMarkdown = `**Note 4 – Financial Instruments**

|  | Cash and Cash Equivalents and Marketable Securities |
| --- | --- |
|  | U.S. Treasury securities |
| Fair value | $ 12,345 |
|  | Corporate bonds |
| Amortized cost | 8,901 |
`

  const chunks = await chunkMarkdown(investmentsMarkdown, { maxChunkSize: 300, overlap: 0 })
  const treasuryOnly = chunks.filter((chunk) => {
    const body = chunk.text.replace(/^#{1,6}\s+.+$/gm, '').trim()
    return body.includes('Treasury') && !/\d/.test(body)
  })
  assert.equal(treasuryOnly.length, 0, 'label-only Treasury row should not stand alone')

  const withValues = chunks.filter((chunk) => chunk.text.includes('U.S. Treasury securities'))
  assert.ok(withValues.length >= 1)
  for (const chunk of withValues) {
    assert.match(chunk.text, /12,345/)
  }

  const absorbed = absorbLabelOnlyChunks(
    [
      {
        startLine: 1,
        endLine: 1,
        text: 'U.S. Treasury securities',
        headerPath: ['**Note 4 – Financial Instruments**'],
      },
      {
        startLine: 2,
        endLine: 3,
        text: '| Fair value | $ 12,345 |',
        headerPath: ['**Note 4 – Financial Instruments**'],
      },
    ],
    500,
  )
  assert.equal(absorbed.length, 1)
  assert.ok(absorbed[0].text.includes('Treasury'))
  assert.ok(absorbed[0].text.includes('12,345'))
}

console.log('markdown-chunks: ok')
