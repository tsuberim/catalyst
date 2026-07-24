import assert from 'node:assert/strict'
import { convertSecHtmlToMarkdown } from './html-to-markdown.ts'

const sampleIxbrl = `<!DOCTYPE html>
<html>
<body>
<div style="display:none">
<ix:header>
<ix:references><link:schemaRef xlink:href="http://fasb.org/us-gaap/2026"/></ix:references>
<ix:resources>
<xbrli:context id="c-1">
<xbrli:entity><xbrli:identifier scheme="http://www.sec.gov/CIK">0000795266</xbrli:identifier></xbrli:entity>
<xbrli:period><xbrli:startDate>2025-04-01</xbrli:startDate><xbrli:endDate>2025-06-30</xbrli:endDate></xbrli:period>
</xbrli:context>
<xbrli:unit id="u-shares"><xbrli:measure>xbrli:shares</xbrli:measure></xbrli:unit>
<xbrli:unit id="u-usd"><xbrli:measure>iso4217:USD</xbrli:measure></xbrli:unit>
</ix:resources>
</ix:header>
</div>
<h1>UNITED STATES SECURITIES AND EXCHANGE COMMISSION</h1>
<p>Washington, D.C. 20549</p>
<h2>FORM <ix:nonNumeric name="dei:DocumentType" contextRef="c-1">10-Q</ix:nonNumeric></h2>
<p>Period ended <ix:nonNumeric name="dei:DocumentPeriodEndDate" contextRef="c-1">June 30, 2025</ix:nonNumeric></p>
<table>
<tr><th></th><th>Three Months Ended</th></tr>
<tr><td>Net sales</td><td><ix:nonFraction name="us-gaap:Revenues" contextRef="c-1" unitRef="u-usd" decimals="-6">94836000000</ix:nonFraction></td></tr>
</table>
</body>
</html>`

{
  const md = await convertSecHtmlToMarkdown(sampleIxbrl)
  assert.match(md, /UNITED STATES SECURITIES AND EXCHANGE COMMISSION/)
  assert.match(md, /10-Q/)
  assert.match(md, /June 30, 2025/)
  assert.match(md, /94836000000|94,836|94836/)
  assert.doesNotMatch(md, /0000795266/)
  assert.doesNotMatch(md, /fasb\.org/)
  assert.doesNotMatch(md, /xbrli:shares/)
  assert.doesNotMatch(md, /iso4217:USD/)
}

console.log('sec2md ixbrl markdown: ok')
