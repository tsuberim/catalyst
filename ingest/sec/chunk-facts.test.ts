import assert from 'node:assert/strict'
import type { MarkdownChunk } from './markdown-chunks.ts'
import {
  callLlmExtract,
  callLlmExtractBatch,
  expandFragmentQuote,
  expandNumericQuote,
  formatChunkForExtraction,
  fuzzyQuoteMatch,
  getFactExtractBatchSize,
  getFactExtractConcurrency,
  hashChunkText,
  inferMetricFromQuote,
  isInstructionalTextFact,
  isChunkTooVagueForExtraction,
  isProceduralFact,
  isRedundantNumberStatement,
  isRejectedZeroValue,
  isUnsupportedInference,
  isValidFactPeriod,
  isVagueFactStatement,
  isVerbatimStatement,
  mergeCachedEntries,
  normalizeWhitespace,
  ollamaSetupError,
  isMisclassifiedNumericTextFact,
  isUnitTypeMismatch,
  parseQuantifiedMetric,
  repairNumberStatement,
  splitQuantifiedMetricsFromQuote,
  parseBatchFactsResponse,
  parseFactPeriod,
  parseFactsResponse,
  quoteFoundInText,
  tokenMatchScore,
  tryUpgradeToNumberFact,
} from './chunk-facts.ts'

const CHUNK =
  'Revenue was $394.3 billion in Q3 2024. Net income rose 12% year over year.'

{
  const chunk =
    'See Note 5 for revenue details. Revenue was $394.3 billion in Q3 2024.'
  const raw = `{
    "facts": [
      {
        "kind": "text",
        "statement": "See Note 5 for revenue",
        "quote": "See Note 5 for revenue details."
      },
      {
        "kind": "number",
        "statement": "Revenue",
        "value": 394.3,
        "unit": "USD billions",
        "period": "Q3 2024",
        "quote": "Revenue was $394.3 billion in Q3 2024."
      }
    ]
  }`
  const facts = parseFactsResponse(raw, chunk)
  assert.equal(facts.length, 1)
  assert.equal(facts[0].kind, 'number')
  if (facts[0].kind === 'number') assert.equal(facts[0].value, 394.3)
}

{
  assert.equal(isProceduralFact('See Note 5', 'See Note 5 for details.'), true)
  assert.equal(
    isProceduralFact('Reference', 'incorporated by reference herein.'),
    true,
  )
  assert.equal(isProceduralFact('Revenue $394B', 'Revenue was $394.3 billion.'), false)
  assert.equal(
    isProceduralFact('Buyback', 'Board authorized a $10B share repurchase.'),
    false,
  )
  assert.equal(
    isProceduralFact(
      'Indicate by check mark whether the Registrant is a large accelerated filer',
      'See the definitions of "large accelerated filer," "accelerated filer"',
    ),
    true,
  )
  assert.equal(isInstructionalTextFact('Indicate by check mark whether...'), true)
  assert.equal(isInstructionalTextFact('See the definitions of accelerated filer'), true)
  assert.equal(isInstructionalTextFact('Refer to Note 5 for details'), true)
  assert.equal(isInstructionalTextFact('What is the registrant status?'), true)
  assert.equal(isInstructionalTextFact('Revenue was $394.3 billion'), false)
}

{
  const chunk =
    'Indicate by check mark whether the Registrant is a large accelerated filer, an accelerated filer, a non-accelerated filer, a smaller reporting company, or an emerging growth company. See the definitions of "large accelerated filer," "accelerated filer," "smaller reporting company," and "emerging growth company" in Rule 12b-2 of the Exchange Act.'
  const raw = `{
    "facts": [
      {
        "kind": "text",
        "statement": "Indicate by check mark whether the Registrant is a large accelerated filer...",
        "quote": "See the definitions of \\"large accelerated filer,\\" \\"accelerated filer\\""
      }
    ]
  }`
  assert.deepEqual(parseFactsResponse(raw, chunk), [])
}

{
  const chunk =
    'Board authorized a $10 billion share repurchase. See Exhibit 99.1 incorporated by reference.'
  const raw = `{
    "facts": [
      {
        "kind": "text",
        "statement": "Board authorized share repurchase",
        "quote": "Board authorized a $10 billion share repurchase."
      },
      {
        "kind": "text",
        "statement": "See Exhibit 99.1",
        "quote": "See Exhibit 99.1 incorporated by reference."
      }
    ]
  }`
  const facts = parseFactsResponse(raw, chunk)
  assert.equal(facts.length, 1)
  assert.equal(facts[0].kind, 'text')
  assert.match(facts[0].statement, /repurchase/i)
  assert.equal(isMisclassifiedNumericTextFact('$10B share repurchase authorized'), true)
}

{
  const vagueChunks: MarkdownChunk[] = [
    {
      index: 60,
      startLine: 1,
      endLine: 1,
      headerPath: ['## Cybersecurity risks'],
      text: 'interfering with customer transactions',
      embedText: '## Cybersecurity risks\n\ninterfering with customer transactions',
    },
    {
      index: 65,
      startLine: 2,
      endLine: 2,
      headerPath: ['## Regulatory risks'],
      text: 'government investigations',
      embedText: '## Regulatory risks\n\ngovernment investigations',
    },
    {
      index: 59,
      startLine: 3,
      endLine: 4,
      headerPath: ['### Substantial investment required'],
      text: '### Substantial investment required\n\nSubstantial investment required',
      embedText:
        '### Substantial investment required\n\nSubstantial investment required',
    },
  ]
  for (const chunk of vagueChunks) {
    assert.equal(isChunkTooVagueForExtraction(chunk), true, `chunk ${chunk.index} should be vague`)
  }

  const goodChunk: MarkdownChunk = {
    index: 63,
    startLine: 5,
    endLine: 5,
    headerPath: ['## Authentication'],
    text: 'We require multifactor authentication for all employees accessing production systems and customer data.',
    embedText:
      '## Authentication\n\nWe require multifactor authentication for all employees accessing production systems and customer data.',
  }
  assert.equal(isChunkTooVagueForExtraction(goodChunk), false)

  const numericChunk: MarkdownChunk = {
    index: 10,
    startLine: 6,
    endLine: 6,
    headerPath: [],
    text: 'Revenue was $394.3 billion.',
    embedText: 'Revenue was $394.3 billion.',
  }
  assert.equal(isChunkTooVagueForExtraction(numericChunk), false)

  const labelChunk: MarkdownChunk = {
    index: 155,
    startLine: 1,
    endLine: 1,
    headerPath: [],
    text: 'U.S. Treasury securities',
    embedText: 'U.S. Treasury securities',
  }
  assert.equal(isChunkTooVagueForExtraction(labelChunk), true)
}

{
  const raw = `{
    "facts": [
      {
        "kind": "number",
        "statement": "Revenue",
        "value": 394.3,
        "unit": "USD billions",
        "period": "Q3 2024",
        "quote": "Revenue was $394.3 billion in Q3 2024."
      },
      {
        "kind": "number",
        "statement": "Net income growth rate",
        "value": 12,
        "unit": "percent",
        "quote": "Net income rose 12% year over year."
      },
      {
        "kind": "text",
        "statement": "Net income grew YoY",
        "quote": "Net income rose 12% year over year."
      }
    ]
  }`
  const facts = parseFactsResponse(raw, CHUNK)
  assert.equal(facts.length, 3)
  assert.equal(facts[0].kind, 'number')
  if (facts[0].kind === 'number') {
    assert.equal(facts[0].statement, 'Revenue')
    assert.equal(facts[0].value, 394.3)
    assert.equal(facts[0].unit, 'USD billions')
    assert.equal(facts[0].period, 'FY2024-Q3')
    assert.equal(facts[0].quote, 'Revenue was $394.3 billion in Q3 2024.')
  }
  assert.equal(facts[2].kind, 'text')
}

{
  const fenced =
    '```json\n{"facts":[{"kind":"number","statement":"Revenue","value":394.3,"unit":"USD billions","quote":"Revenue was $394.3 billion in Q3 2024."}]}\n```'
  const facts = parseFactsResponse(fenced, CHUNK)
  assert.equal(facts.length, 1)
  if (facts[0].kind === 'number') assert.equal(facts[0].value, 394.3)
}

{
  assert.deepEqual(parseFactsResponse('not json', CHUNK), [])
  assert.deepEqual(parseFactsResponse('{"facts":[]}', CHUNK), [])
  assert.deepEqual(parseFactsResponse('{"facts":[{"statement":""}]}', CHUNK), [])
  assert.deepEqual(
    parseFactsResponse('{"facts":[{"kind":"bogus","statement":"x","quote":"Revenue"}]}', CHUNK),
    [],
  )
}

{
  const raw = `{"facts":[{"kind":"number","statement":"Bad quote","value":1,"unit":"USD","quote":"not in chunk"}]}`
  assert.deepEqual(parseFactsResponse(raw, CHUNK), [])
}

{
  const raw = `{"facts":[{"kind":"number","statement":"Revenue $394.3B","value":394.3,"unit":"USD billions","period":"Q3 2024","quote":"Q3 2024 revenue totaled $394.3 billion"}]}`
  assert.deepEqual(parseFactsResponse(raw, CHUNK), [])
}

{
  const raw = `{"facts":[{"kind":"text","statement":"Net income up 12% YoY","quote":"Net income increased 12% year-over-year"}]}`
  assert.deepEqual(parseFactsResponse(raw, CHUNK), [])
}

{
  const spacedChunk = 'Revenue was  $394.3   billion in Q3 2024.'
  const raw = `{"facts":[{"kind":"number","statement":"Revenue","value":394.3,"unit":"USD billions","quote":"Revenue was $394.3 billion in Q3 2024."}]}`
  const facts = parseFactsResponse(raw, spacedChunk)
  assert.equal(facts.length, 1)
}

{
  assert.equal(normalizeWhitespace('  a   b\n c  '), 'a b c')
  assert.equal(quoteFoundInText('a b', 'a   b'), true)
  assert.equal(quoteFoundInText('missing', CHUNK), false)
}

{
  const raw = `{"facts":[{"kind":"number","statement":"Revenue","value":394.3,"quote":"Revenue was $394.3 billion in Q3 2024."}]}`
  const facts = parseFactsResponse(raw, CHUNK)
  assert.equal(facts.length, 1)
  if (facts[0].kind === 'number') assert.equal(facts[0].unit, 'USD billions')
  const zeroValue = `{"facts":[{"kind":"number","statement":"Revenue","value":0,"quote":"Revenue was $394.3 billion in Q3 2024."}]}`
  assert.deepEqual(parseFactsResponse(zeroValue, CHUNK), [])
  const raw2 = `{"facts":[{"kind":"text","statement":"No quote field"}]}`
  assert.deepEqual(parseFactsResponse(raw2, CHUNK), [])
}

{
  const raw = `{
    "facts": [
      {
        "kind": "number",
        "statement": "Net sales",
        "value": 394.3,
        "unit": "USD billions",
        "period": "FY2024",
        "quote": "Net sales increased 8% year-over-year to $394.3 billion for fiscal 2024"
      }
    ]
  }`
  const chunk =
    'Net sales increased 8% year-over-year to $394.3 billion for fiscal 2024, compared to $365.8 billion in fiscal 2023.'
  const facts = parseFactsResponse(raw, chunk)
  assert.equal(facts.length, 1)
  assert.equal(facts[0].kind, 'number')
  if (facts[0].kind === 'number') {
    assert.equal(facts[0].value, 394.3)
    assert.equal(facts[0].statement, 'Net sales')
    assert.match(facts[0].quote, /\$394\.3 billion/)
  }
}

{
  const chunk =
    '14,776,353,000 shares of common stock were issued and outstanding as of October 17, 2025.'
  const badRaw = `{
    "facts": [
      {
        "kind": "number",
        "statement": "As of October 17, 2025, there were 14,776,353,000 shares of common stock issued and outstanding.",
        "value": 14776353000,
        "unit": "shares",
        "period": "Q3 FY2025",
        "quote": "14,776,353,000 shares of common stock were issued and outstanding as of October 17, 2025."
      }
    ]
  }`
  assert.deepEqual(parseFactsResponse(badRaw, chunk), [])

  const goodRaw = `{
    "facts": [
      {
        "kind": "number",
        "statement": "Common stock shares issued and outstanding",
        "value": 14776353000,
        "unit": "shares",
        "period": "Q3 FY2025",
        "quote": "14,776,353,000 shares of common stock were issued and outstanding as of October 17, 2025."
      }
    ]
  }`
  const facts = parseFactsResponse(goodRaw, chunk)
  assert.equal(facts.length, 1)
  assert.equal(facts[0].kind, 'number')
  if (facts[0].kind === 'number') {
    assert.equal(facts[0].statement, 'Common stock shares issued and outstanding')
    assert.equal(facts[0].value, 14776353000)
    assert.equal(facts[0].unit, 'shares')
    assert.equal(facts[0].period, 'FY2025-Q3')
    assert.equal(
      facts[0].quote,
      '14,776,353,000 shares of common stock were issued and outstanding as of October 17, 2025.',
    )
  }
}

{
  assert.equal(
    isRedundantNumberStatement(
      'As of October 17, 2025, there were 14,776,353,000 shares of common stock issued and outstanding.',
      14776353000,
      '14,776,353,000 shares of common stock were issued and outstanding as of October 17, 2025.',
      'Q3 FY2025',
    ),
    true,
  )
  assert.equal(
    isRedundantNumberStatement(
      'Common stock shares issued and outstanding',
      14776353000,
      '14,776,353,000 shares of common stock were issued and outstanding as of October 17, 2025.',
      'Q3 FY2025',
    ),
    false,
  )
  assert.equal(isRedundantNumberStatement('Revenue was $394.3B', 394.3, 'Revenue was $394.3 billion.'), true)
  assert.equal(isRedundantNumberStatement('Revenue', 394.3, 'Revenue was $394.3 billion.'), false)
}

{
  assert.equal(
    isVerbatimStatement(
      'Net sales increased 12% to $394.3 billion in fiscal 2024',
      'Net sales increased 12% to $394.3 billion in fiscal 2024 compared to $383.3 billion in fiscal 2023.',
    ),
    true,
  )
  assert.equal(
    isVerbatimStatement(
      'Net sales were $394.3B in fiscal 2024, up 12% YoY from $383.3B',
      'Net sales increased 12% to $394.3 billion in fiscal 2024 compared to $383.3 billion in fiscal 2023.',
    ),
    false,
  )
  assert.equal(isVerbatimStatement('Revenue was $394.3B', 'Revenue was $394.3 billion in Q3 2024.'), false)
  assert.equal(isVerbatimStatement('Net income rose 12%', 'Net income rose 12% year over year.'), true)

  const chunk =
    'Net sales increased 12% to $394.3 billion in fiscal 2024 compared to $383.3 billion in fiscal 2023.'
  const verbatimRaw = `{"facts":[{"kind":"number","statement":"Net sales increased 12% to $394.3 billion in fiscal 2024","value":394.3,"unit":"USD billions","quote":"Net sales increased 12% to $394.3 billion in fiscal 2024 compared to $383.3 billion in fiscal 2023."}]}`
  const repaired = parseFactsResponse(verbatimRaw, chunk)
  assert.equal(repaired.length, 1)
  if (repaired[0].kind === 'number') assert.equal(repaired[0].statement, 'Net sales')
}

{
  const chunk = 'Revenue was $394.3 billion in Q3 2024.'
  const raw = `{"facts":[{"kind":"number","statement":"Revenue","value":394.3,"unit":"USD billions","quote":"Revenue was $394.3 billion in Q3 2024."}]}`
  const facts = parseFactsResponse(raw, chunk)
  assert.equal(facts.length, 1)
  if (facts[0].kind === 'number') assert.equal(facts[0].value, 394.3)
}

{
  assert.equal(
    fuzzyQuoteMatch('Net income rose 12% year over year', 'Net income rose 12% year over year.'),
    true,
  )
  assert.equal(
    tokenMatchScore('revenue was 394.3 billion', 'Revenue was $394.3 billion in Q3 2024.'),
    1,
  )
}

{
  const h1 = hashChunkText('same text')
  const h2 = hashChunkText('same text')
  const h3 = hashChunkText('other text')
  assert.equal(h1, h2)
  assert.notEqual(h1, h3)
  assert.equal(h1.length, 16)
}

{
  const msg = ollamaSetupError('llama3.2:3b')
  assert.match(msg, /ollama pull llama3\.2:3b/)
}

{
  const originalFetch = globalThis.fetch
  const chunkText = 'Revenue was $100 million.'
  globalThis.fetch = async (input, init) => {
    assert.match(String(input), /\/v1\/chat\/completions$/)
    const body = JSON.parse(String(init?.body))
    assert.equal(body.model, 'llama3.2:3b')
    assert.equal(body.format, 'json')
    assert.equal(body.response_format.type, 'json_object')
    assert.equal(body.temperature, 0)
    return new Response(
      JSON.stringify({
        choices: [
          {
            message: {
              content:
                '{"facts":[{"kind":"number","statement":"Revenue","value":100,"unit":"USD millions","quote":"Revenue was $100 million."}]}',
            },
          },
        ],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    )
  }

  try {
    const facts = await callLlmExtract(chunkText, 'llama3.2:3b')
    assert.equal(facts.length, 1)
    if (facts[0].kind === 'number') {
      assert.equal(facts[0].statement, 'Revenue')
      assert.equal(facts[0].value, 100)
      assert.equal(facts[0].quote, 'Revenue was $100 million.')
    }
  } finally {
    globalThis.fetch = originalFetch
  }
}

{
  const originalFetch = globalThis.fetch
  globalThis.fetch = async () =>
    new Response('model not found', { status: 404, statusText: 'Not Found' })

  try {
    await assert.rejects(
      () => callLlmExtract('text', 'missing:model'),
      /ollama pull missing:model/,
    )
  } finally {
    globalThis.fetch = originalFetch
  }
}

{
  const original = process.env.FACT_EXTRACT_CONCURRENCY
  delete process.env.FACT_EXTRACT_CONCURRENCY
  assert.equal(getFactExtractConcurrency(), 4)
  process.env.FACT_EXTRACT_CONCURRENCY = '12'
  assert.equal(getFactExtractConcurrency(), 12)
  process.env.FACT_EXTRACT_CONCURRENCY = '0'
  assert.equal(getFactExtractConcurrency(), 4)
  process.env.FACT_EXTRACT_CONCURRENCY = '99'
  assert.equal(getFactExtractConcurrency(), 32)
  if (original === undefined) delete process.env.FACT_EXTRACT_CONCURRENCY
  else process.env.FACT_EXTRACT_CONCURRENCY = original
}

{
  const original = process.env.FACT_EXTRACT_BATCH_SIZE
  delete process.env.FACT_EXTRACT_BATCH_SIZE
  assert.equal(getFactExtractBatchSize(), 1)
  process.env.FACT_EXTRACT_BATCH_SIZE = '5'
  assert.equal(getFactExtractBatchSize(), 5)
  process.env.FACT_EXTRACT_BATCH_SIZE = '0'
  assert.equal(getFactExtractBatchSize(), 1)
  process.env.FACT_EXTRACT_BATCH_SIZE = '99'
  assert.equal(getFactExtractBatchSize(), 8)
  if (original === undefined) delete process.env.FACT_EXTRACT_BATCH_SIZE
  else process.env.FACT_EXTRACT_BATCH_SIZE = original
}

{
  const chunks: MarkdownChunk[] = [
    {
      index: 0,
      startLine: 1,
      endLine: 1,
      headerPath: [],
      text: 'Revenue was $100 million.',
      embedText: 'Revenue was $100 million.',
    },
    {
      index: 1,
      startLine: 2,
      endLine: 2,
      headerPath: [],
      text: 'Net income rose 12%.',
      embedText: 'Net income rose 12%.',
    },
  ]
  const raw = `{
    "chunks": [
      {
        "index": 0,
        "facts": [
          {
            "kind": "number",
            "statement": "Revenue",
            "value": 100,
            "unit": "USD millions",
            "quote": "Revenue was $100 million."
          }
        ]
      },
      {
        "index": 1,
        "facts": [
          {
            "kind": "text",
            "statement": "Net income up 12%",
            "quote": "Net income rose 12%."
          }
        ]
      }
    ]
  }`
  const byIndex = parseBatchFactsResponse(raw, chunks)
  assert.equal(byIndex.size, 2)
  assert.equal(byIndex.get(0)?.length, 1)
  assert.equal(byIndex.get(1)?.length, 1)
}

{
  const chunks: MarkdownChunk[] = [
    {
      index: 0,
      startLine: 1,
      endLine: 1,
      headerPath: [],
      text: 'Revenue was $100 million.',
      embedText: 'Revenue was $100 million.',
    },
  ]
  const { entries, pending, cachedCount } = mergeCachedEntries(
    {
      accession: 'a',
      filename: 'f.htm',
      model: 'm',
      configured: true,
      cached: true,
      chunks: [
        {
          index: 0,
          textHash: hashChunkText('Revenue was $100 million.'),
          extracted: true,
          facts: [
            {
              kind: 'number',
              statement: 'Revenue',
              value: 100,
              unit: 'USD millions',
              quote: 'Revenue was $100 million.',
            },
          ],
        },
      ],
    },
    chunks,
  )
  assert.equal(pending.length, 0)
  assert.equal(cachedCount, 1)
  assert.equal(entries[0].facts.length, 1)
}

{
  const chunks: MarkdownChunk[] = [
    {
      index: 0,
      startLine: 1,
      endLine: 1,
      headerPath: [],
      text: 'Pending text.',
      embedText: 'Pending text.',
    },
  ]
  const { pending } = mergeCachedEntries(
    {
      accession: 'a',
      filename: 'f.htm',
      model: 'm',
      configured: true,
      cached: false,
      chunks: [
        {
          index: 0,
          textHash: hashChunkText('Pending text.'),
          facts: [],
        },
      ],
    },
    chunks,
  )
  assert.equal(pending.length, 1)
}

{
  const chunks: MarkdownChunk[] = [
    {
      index: 0,
      startLine: 1,
      endLine: 1,
      headerPath: [],
      text: 'Changed text.',
      embedText: 'Changed text.',
    },
  ]
  const { pending, cachedCount } = mergeCachedEntries(
    {
      accession: 'a',
      filename: 'f.htm',
      model: 'm',
      configured: true,
      cached: true,
      chunks: [
        {
          index: 0,
          textHash: hashChunkText('Old text.'),
          extracted: true,
          facts: [{ kind: 'text', statement: 'old', quote: 'Old text.' }],
        },
      ],
    },
    chunks,
  )
  assert.equal(pending.length, 1)
  assert.equal(cachedCount, 0)
}

{
  const originalFetch = globalThis.fetch
  const chunks: MarkdownChunk[] = [
    {
      index: 0,
      startLine: 1,
      endLine: 1,
      headerPath: [],
      text: 'Revenue was $100 million.',
      embedText: 'Revenue was $100 million.',
    },
    {
      index: 1,
      startLine: 2,
      endLine: 2,
      headerPath: [],
      text: 'Net income rose 12%.',
      embedText: 'Net income rose 12%.',
    },
  ]
  globalThis.fetch = async (input, init) => {
    assert.match(String(input), /\/v1\/chat\/completions$/)
    const body = JSON.parse(String(init?.body))
    assert.equal(body.model, 'llama3.2:3b')
    assert.match(body.messages[1].content, /\[CHUNK 0\]/)
    assert.match(body.messages[1].content, /\[CHUNK 1\]/)
    return new Response(
      JSON.stringify({
        choices: [
          {
            message: {
              content:
                '{"chunks":[{"index":0,"facts":[{"kind":"number","statement":"Revenue","value":100,"unit":"USD millions","quote":"Revenue was $100 million."}]},{"index":1,"facts":[{"kind":"text","statement":"Net income up 12%","quote":"Net income rose 12%."}]}]}',
            },
          },
        ],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    )
  }

  try {
    const byIndex = await callLlmExtractBatch(chunks, 'llama3.2:3b')
    assert.equal(byIndex.get(0)?.length, 1)
    assert.equal(byIndex.get(1)?.length, 1)
  } finally {
    globalThis.fetch = originalFetch
  }
}

{
  assert.deepEqual(parseFactPeriod('2025-10-17'), { kind: 'date', date: '2025-10-17' })
  assert.deepEqual(parseFactPeriod('FY2025-Q3'), {
    kind: 'fiscal_quarter',
    year: 2025,
    quarter: 3,
  })
  assert.deepEqual(parseFactPeriod('FY2024'), { kind: 'fiscal_year', year: 2024 })
  assert.deepEqual(parseFactPeriod('2025'), { kind: 'calendar_year', year: 2025 })
  assert.deepEqual(parseFactPeriod('2024-01-01/2024-03-31'), {
    kind: 'range',
    start: '2024-01-01',
    end: '2024-03-31',
  })
  assert.equal(parseFactPeriod('Q3 FY2025')?.kind, 'fiscal_quarter')
  assert.equal(parseFactPeriod('Q3 2024')?.kind, 'fiscal_quarter')
  assert.equal(parseFactPeriod('fiscal 2024')?.kind, 'fiscal_year')
  assert.equal(parseFactPeriod('October 17, 2025'), null)
  assert.equal(isValidFactPeriod(undefined), true)
  assert.equal(isValidFactPeriod('FY2024'), true)
  assert.equal(isValidFactPeriod('Q3 2024'), true)
  assert.equal(isValidFactPeriod('not-a-period'), false)
}

{
  const chunk = 'Revenue was $394.3 billion in Q3 2024.'
  const raw = `{"facts":[{"kind":"number","statement":"Revenue","value":394.3,"unit":"USD billions","period":"October 17, 2025","quote":"Revenue was $394.3 billion in Q3 2024."}]}`
  assert.deepEqual(parseFactsResponse(raw, chunk), [])
}

{
  const quote = '| Total net sales | $ 416,161 | 6 % | $ 391,035 | 2 % | $ 383,285 |'
  assert.equal(isUnitTypeMismatch('Total net sales', 416161, 'USD millions', quote), false)
  assert.equal(isUnitTypeMismatch('Growth rate', 6, 'USD millions', quote), true)
}

{
  const stats = {
    extracted: 0,
    rejectedQuote: 0,
    rejectedInvalid: 0,
    rejectedPeriod: 0,
    rejectedProcedural: 0,
    rejectedVerbatim: 0,
    rejectedInference: 0,
    llmEmpty: 0,
    skippedVague: 0,
  }
  const chunk = 'Revenue was $394.3 billion in Q3 2024.'
  const raw = `{"facts":[{"kind":"number","statement":"Revenue","value":394.3,"unit":"USD billions","period":"Q3 FY2025","quote":"Revenue was $394.3 billion in Q3 2024."}]}`
  const facts = parseFactsResponse(raw, chunk, stats)
  assert.equal(facts.length, 1)
  if (facts[0].kind === 'number') assert.equal(facts[0].period, 'FY2025-Q3')
  assert.equal(stats.rejectedPeriod, 0)
}

{
  assert.equal(isRejectedZeroValue(0), true)
  assert.equal(isRejectedZeroValue(-0), true)
  assert.equal(isRejectedZeroValue(1e-15), true)
  assert.equal(isRejectedZeroValue(125.4), false)
  assert.equal(isRejectedZeroValue(-0.5), false)

  const chunk =
    '| Segment | FY2024 |\n| --- | --- |\n| Americas | 125.4 |\n| Europe | 98.2 |'
  const badRaw = `{
    "facts": [
      {
        "kind": "number",
        "statement": "Americas",
        "value": 0,
        "unit": "USD billions",
        "period": "FY2024",
        "quote": "| Americas"
      }
    ]
  }`
  const stats = {
    extracted: 0,
    rejectedQuote: 0,
    rejectedInvalid: 0,
    rejectedPeriod: 0,
    rejectedProcedural: 0,
    rejectedVerbatim: 0,
    rejectedInference: 0,
    llmEmpty: 0,
    skippedVague: 0,
  }
  assert.deepEqual(parseFactsResponse(badRaw, chunk, stats), [])
  assert.equal(stats.rejectedInvalid, 1)

  const goodRaw = `{
    "facts": [
      {
        "kind": "number",
        "statement": "Americas revenue",
        "value": 125.4,
        "unit": "USD billions",
        "period": "FY2024",
        "quote": "| Americas | 125.4 |"
      }
    ]
  }`
  const facts = parseFactsResponse(goodRaw, chunk)
  assert.equal(facts.length, 1)
  if (facts[0].kind === 'number') assert.equal(facts[0].value, 125.4)
}

{
  const chunk =
    "The Company's customers are primarily in the consumer, small and mid-sized business, education, enterprise and government markets."
  assert.equal(
    isUnsupportedInference(
      'Market share dominance',
      "The Company's customers are primarily in the consumer, small and mid-sized business, education, enterprise and government markets.",
    ),
    true,
  )
  assert.equal(
    isUnsupportedInference(
      'Customers primarily in consumer, SMB, education, enterprise, and government markets',
      chunk,
    ),
    false,
  )

  const raw = `{
    "facts": [
      {
        "kind": "text",
        "statement": "Market share dominance",
        "quote": "The Company's customers are primarily in the consumer, small and mid-sized business, education, enterprise and government markets."
      }
    ]
  }`
  const stats = {
    extracted: 0,
    rejectedQuote: 0,
    rejectedInvalid: 0,
    rejectedPeriod: 0,
    rejectedProcedural: 0,
    rejectedVerbatim: 0,
    rejectedInference: 0,
    llmEmpty: 0,
    skippedVague: 0,
  }
  assert.deepEqual(parseFactsResponse(raw, chunk, stats), [])
  assert.equal(stats.rejectedInference, 1)

  const goodRaw = `{
    "facts": [
      {
        "kind": "text",
        "statement": "Serves consumer, SMB, education, enterprise, and government customer segments",
        "quote": "The Company's customers are primarily in the consumer, small and mid-sized business, education, enterprise and government markets."
      }
    ]
  }`
  const facts = parseFactsResponse(goodRaw, chunk)
  assert.equal(facts.length, 1)
  assert.equal(facts[0].kind, 'text')
}

{
  const chunkText =
    "| Description of the Matter | As discussed in Note 7 to the financial statements, the Company is subject to income taxes in the U.S. and numerous foreign jurisdictions. As of September 27, 2025, the total amount of gross unrecognized tax benefits was $23.2 billion, of which $10.6 billion, if recognized, would impact the Company's effective tax rate. In accounting for some of the uncertain tax positions, the Company uses significant judgment. |"

  const raw = `{
    "facts": [
      {
        "kind": "text",
        "statement": "Effective tax rate impact",
        "quote": "$10.6 billion, if recognized, would impact the Company's effective tax rate."
      }
    ]
  }`

  const facts = parseFactsResponse(raw, chunkText)
  assert.equal(facts.length, 1)
  assert.equal(facts[0].kind, 'number')
  if (facts[0].kind === 'number') {
    assert.equal(facts[0].statement, 'Unrecognized tax benefits (effective tax rate impact portion)')
    assert.equal(facts[0].value, 10.6)
    assert.equal(facts[0].unit, 'USD billions')
    assert.match(facts[0].quote, /gross unrecognized tax benefits was \$23\.2 billion/)
    assert.match(facts[0].quote, /\$10\.6 billion, if recognized/)
  }

  assert.equal(isVagueFactStatement('Effective tax rate impact', '$10.6 billion, if recognized'), true)
  assert.equal(
    inferMetricFromQuote(
      "gross unrecognized tax benefits was $23.2 billion, of which $10.6 billion, if recognized, would impact the Company's effective tax rate.",
    ),
    'Unrecognized tax benefits (effective tax rate impact portion)',
  )

  const expanded = expandFragmentQuote(
    "$10.6 billion, if recognized, would impact the Company's effective tax rate.",
    chunkText,
  )
  assert.match(expanded, /gross unrecognized tax benefits/)

  const upgraded = tryUpgradeToNumberFact(
    {
      kind: 'text',
      statement: 'Effective tax rate impact',
      quote: expanded,
    },
    expanded,
  )
  assert.equal(upgraded.kind, 'number')
}

{
  const chunk =
    'During 2025, the Company repurchased 402 million shares of its common stock for $ 89.3 billion.'

  assert.equal(
    parseQuantifiedMetric('repurchased 402 million shares of its common stock')?.value,
    402_000_000,
  )
  assert.equal(parseQuantifiedMetric('for $ 89.3 billion')?.value, 89.3)
  assert.equal(parseQuantifiedMetric('for $ 89.3 billion')?.unit, 'USD billions')
  assert.equal(
    isMisclassifiedNumericTextFact('Repurchased 402M shares for $89.3B in 2025'),
    true,
  )

  const textRaw = `{
    "facts": [{
      "kind": "text",
      "statement": "Repurchased 402M shares for $89.3B in 2025",
      "quote": "During 2025, the Company repurchased 402 million shares of its common stock for $ 89.3 billion."
    }]
  }`
  const fromText = parseFactsResponse(textRaw, chunk)
  assert.equal(fromText.length, 2)
  assert.equal(fromText[0].kind, 'number')
  assert.equal(fromText[1].kind, 'number')

  const raw = `{
    "facts": [
      {
        "kind": "number",
        "statement": "Common stock repurchased (shares)",
        "value": 402,
        "unit": "shares",
        "period": "2025",
        "quote": "repurchased 402 million shares of its common stock"
      },
      {
        "kind": "number",
        "statement": "Share repurchase program spend",
        "value": 89.3,
        "unit": "USD",
        "period": "2025",
        "quote": "for $ 89.3 billion"
      }
    ]
  }`
  const facts = parseFactsResponse(raw, chunk)
  assert.equal(facts.length, 2)
  assert.equal(facts[0].kind, 'number')
  assert.equal(facts[1].kind, 'number')
  if (facts[0].kind === 'number') {
    assert.equal(facts[0].statement, 'Common stock repurchased (shares)')
    assert.equal(facts[0].value, 402_000_000)
    assert.equal(facts[0].unit, 'shares')
    assert.equal(facts[0].period, '2025')
  }
  if (facts[1].kind === 'number') {
    assert.equal(facts[1].statement, 'Share repurchase program spend')
    assert.equal(facts[1].value, 89_300_000_000)
    assert.equal(facts[1].unit, 'USD')
    assert.equal(facts[1].period, '2025')
  }
}

{
  const chunk =
    '| Item | Amount (USD) |\n| --- | --- |\n| Total lease liabilities | 13,620 |\n| Other liabilities | 5,000 |'
  const raw = `{
    "facts": [{
      "kind": "number",
      "statement": "Total lease liabilities",
      "value": 13620,
      "unit": "USD",
      "quote": "Total lease liabilities"
    }]
  }`
  const facts = parseFactsResponse(raw, chunk)
  assert.equal(facts.length, 1)
  assert.equal(facts[0].kind, 'number')
  if (facts[0].kind === 'number') {
    assert.match(facts[0].quote, /13,?620/)
    assert.match(facts[0].quote, /Total lease liabilities/i)
  }

  const expanded = expandNumericQuote(
    'Total lease liabilities',
    'Total lease liabilities',
    13620,
    chunk,
  )
  assert.match(expanded, /13,?620/)
  assert.match(expanded, /Total lease liabilities/i)
}

{
  const chunk: MarkdownChunk = {
    index: 0,
    startLine: 1,
    endLine: 5,
    headerPath: ['**Note 4 – Financial Instruments**'],
    text: '| Fair value | $ 12,345 |\n| U.S. Treasury securities |',
    embedText: '**Note 4 – Financial Instruments**\n\n| Fair value | $ 12,345 |',
  }
  const formatted = formatChunkForExtraction(chunk)
  assert.match(formatted, /^SECTION: Note 4 – Financial Instruments/)
  assert.ok(formatted.includes('12,345'))

  assert.equal(
    repairNumberStatement(
      'Net sales increased 12% to $394.3 billion in fiscal 2024',
      'Net sales increased 12% to $394.3 billion in fiscal 2024 compared to $383.3 billion in fiscal 2023.',
    ),
    'Net sales',
  )
  assert.equal(
    repairNumberStatement(
      'As of September 27, 2025, there were 14,776,353,000 shares outstanding',
      '14,776,353,000 shares of common stock were issued and outstanding as of October 17, 2025.',
    ),
    'Common stock shares issued and outstanding',
  )

  const split = splitQuantifiedMetricsFromQuote(
    'During 2025, the Company repurchased 402 million shares of its common stock for $ 89.3 billion.',
    '2025',
  )
  assert.equal(split.length, 2)
}

console.log('chunk-facts: ok')
