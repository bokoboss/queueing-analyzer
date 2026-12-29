// Exercise browser-only report writers directly. The application's UI download flows are tested separately.
import { chromium } from 'playwright'
import { createServer } from 'vite'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import JSZip from 'jszip'
import Papa from 'papaparse'
import Excel from 'exceljs'

const out = 'output/report-checks'
const srv = await createServer({
  configFile: false,
  logLevel: 'error',
  cacheDir: 'node_modules/.vite-report-check',
  server: {
    host: '127.0.0.1',
    port: 5883,
    strictPort: false,
    fs: { deny: ['**/QA2/**', '**/legacy/**', '**/output/**'] },
  },
  optimizeDeps: { include: ['zod', 'pdfmake/build/pdfmake', 'docx', 'exceljs', 'jszip', 'katex'] },
  plugins: [
    {
      name: 'report-check',
      configureServer(v) {
        v.middlewares.use('/fixture', (_req, res) => {
          res.setHeader('Content-Type', 'text/html')
          res.end('<!doctype html><html><body><h1>Report verification</h1></body></html>')
        })
      },
    },
  ],
})
await srv.listen()
const browser = await chromium.launch()
try {
  await mkdir(out, { recursive: true })
  const page = await browser.newPage()
  page.on('console', (msg) => {
    if (['error', 'warning'].includes(msg.type())) console.log(msg.text().slice(0, 300))
  })
  page.on('pageerror', (e) => console.error(e))
  await page.goto(srv.resolvedUrls.local[0] + 'fixture')
  await page.evaluate(async () => {
    const api = await import('/src/report/index.ts')
    const { examples } = await import('/src/domain.ts')
    const { calculate } = await import('/src/design.ts')
    const project = examples()
    const run = await calculate(project.scenarios[0])
    window.testReport = { api, ctx: { project, run } }
  })
  for (const format of ['svg', 'png', 'pdf', 'docx', 'xlsx', 'md', 'json', 'csv', 'zip']) {
    console.time(format)
    const [download] = await Promise.all([
      page.waitForEvent('download', { timeout: 120000 }),
      page.evaluate(async (f) => window.testReport.api.download(window.testReport.ctx, f), format),
    ])
    await download.saveAs(out + '/G08.' + format)
    console.timeEnd(format)
  }
  const json = JSON.parse(await readFile(out + '/G08.json', 'utf8'))
  const { run } = json
  const csv = Papa.parse(await readFile(out + '/G08.csv', 'utf8'), { header: true, skipEmptyLines: true })
  assert.equal(csv.data.length, 300)
  assert.equal(csv.errors.length, 0)
  assert.equal(csv.data[0].runId, run.runId)
  const svg = await readFile(out + '/G08.svg', 'utf8')
  assert.ok(svg.includes(run.runId) && svg.includes('30 m') && svg.includes('base64,'))
  const png = await readFile(out + '/G08.png')
  assert.equal(png.readUInt32BE(16), 2750)
  const md = await readFile(out + '/G08.md', 'utf8')
  for (const text of [run.runId, '840', '1560', '8100']) assert.ok(md.includes(text))
  const book = new Excel.Workbook()
  await book.xlsx.readFile(out + '/G08.xlsx')
  assert.equal(book.getWorksheet('Events').rowCount, 901)
  assert.equal(book.getWorksheet('Vehicle Records').rowCount, 301)
  assert.equal(book.getWorksheet('Spillback Events').rowCount, 31)
  const docx = await JSZip.loadAsync(await readFile(out + '/G08.docx'))
  const xml = await docx.file('word/document.xml').async('text')
  for (const text of [run.runId, '840', '1560', '8100', 'ผลการวิเคราะห์', '>3560<'])
    assert.ok(xml.includes(text), text)
  assert.ok(docx.file('word/fonts/font1.odttf'))
  const pdf = await readFile(out + '/G08.pdf')
  assert.equal(pdf.subarray(0, 4).toString(), '%PDF')
  const archive = await JSZip.loadAsync(await readFile(out + '/G08.zip'))
  const manifest = JSON.parse(await archive.file('manifest.json').async('text'))
  for (const { name, sha256, rows } of manifest.files) {
    const bytes = await archive.file(name).async('nodebuffer')
    assert.equal(createHash('sha256').update(bytes).digest('hex'), sha256, name)
    if (rows != null) {
      const data = Papa.parse(bytes.toString('utf8'), { header: true, skipEmptyLines: true })
      assert.equal(data.errors.length, 0, name)
      assert.equal(data.data.length, rows, name)
    }
  }
  await writeFile(out + '/manifest.json', JSON.stringify(manifest, null, 2))
  console.log('C03 checked', run.runId, manifest.files.length, 'archive members')
  for (const variant of [
    'A01',
    'A01-fixed',
    'unstable',
    'zero',
    'seeded',
    'grid',
    'A02',
    'A03',
    'critical',
    'warm-loss',
    'censored',
    'heterogeneous',
    'imported',
    'decimal',
    'confirmation',
  ]) {
    const summary = await page.evaluate(async (variant) => {
      const { examples, metrics } = await import('/src/domain.ts')
      const { calculate, compare } = await import('/src/design.ts')
      const project = examples()
      const s = project.scenarios[0]
      let comparison
      if (variant === 'warm-loss') {
        Object.assign(s.des, { warmup: 4, duration: 10, lossK: 2 })
        Object.assign(s.des.arrival, { kind: 'observed', times: [-4, -3, 0, 5, 6] })
      } else if (variant === 'censored') {
        Object.assign(s.des, { duration: 5, drain: 0, initial: [{ classId: 'car', remaining: 8, lane: 1 }] })
        Object.assign(s.des.arrival, { kind: 'observed', times: [0, 1, 2] })
      } else if (variant === 'heterogeneous') {
        Object.assign(s.des, {
          lanes: 2,
          queue: 'shortest',
          geometry: 'actual',
          reserve: 1,
          overhang: 0.5,
          duration: 60,
          laneSpecs: [
            { lane: 1, storage: 8 },
            { lane: 2, storage: 13, service: { ...s.des.service, mean: 13 } },
          ],
          closures: [{ lane: 1, kind: 'pause', start: 3, end: 9 }],
        })
        Object.assign(s.des.arrival, { kind: 'observed', times: [0, 0, 1, 1, 2, 2, 4, 7, 11] })
      } else if (variant === 'decimal') {
        const { guess, sheet, periods } = await import('/src/import.ts')
        const raw = 'start,end,count_veh\n23:59,00:00,125\n00:00,00:02,0'
        s.start = '23:59'
        Object.assign(s.des, { duration: 180, storage: 30 })
        s.des.service.mean = 2
        const result = periods(raw, guess(sheet(raw).headers), s, 'constant', 'count', 'A=35.6,B=64.4')
        s.des.arrival = result.arrival
        s.demandImport = result.evidence
        s.sourceType = 'user'
        s.source = 'Synthetic overnight gate allocation'
      } else if (variant === 'imported') {
        const { guess, sheet, periods } = await import('/src/import.ts')
        const raw = 'start,end,count_veh\n0,900,125\n900,3600,375'
        const result = periods(
          raw,
          guess(sheet(raw).headers),
          s,
          'constant',
          'count',
          'A=60,B=40',
          'Private.xlsx',
          'PrivateSheet',
        )
        s.des.arrival = result.arrival
        s.demandImport = result.evidence
        s.sourceType = 'user'
        s.source = 'Imported synthetic test data'
      } else if (variant === 'confirmation') {
        Object.assign(s.des, { replications: 30, precision: 0.05, maxRuns: 600 })
        Object.assign(s.des.arrival, { kind: 'fixed', count: 30 })
        s.criterion = {
          ...s.criterion,
          metric: 'risk',
          threshold: 0.4,
          source: 'Synthetic check only',
          unit: metrics.risk[0],
          population: metrics.risk[1],
        }
        comparison = await compare([s], s.criterion, { variable: 'service', low: 4, high: 5, increment: 1 })
      } else if (variant === 'grid') {
        const criterion = {
          ...s.criterion,
          metric: 'peakM',
          threshold: 30,
          source: 'Synthetic study criterion',
          unit: metrics.peakM[0],
          population: metrics.peakM[1],
        }
        comparison = await compare([s], criterion, { variable: 'service', low: 3, high: 4, increment: 1 })
      } else if (variant === 'seeded') {
        s.des.arrival.kind = 'fixed'
        s.des.replications = 32
        s.des.seed = 10001
      } else if (variant === 'zero') {
        s.des.arrival.kind = 'constant'
        s.des.arrival.rate = 0
      } else {
        s.mode = 'quick'
        if (variant === 'A01-fixed') s.quick.model = 'M/D/1'
        if (variant === 'unstable') s.quick.lambda = 450
        if (variant === 'A02') Object.assign(s.quick, { model: 'M/M/c', lambda: 650, c: 2 })
        if (variant === 'A03') Object.assign(s.quick, { model: 'M/M/1/K', lambda: 450, K: 5 })
        if (variant === 'critical')
          Object.assign(s.quick, { model: 'M/M/c', lambda: 0.3, c: 3, enteredRate: 0.1, service: 36000 })
      }
      const run = await calculate(s, variant === 'seeded' ? 2 : 1)
      window.testReport.ctx = {
        project,
        run,
        comparison,
        en: variant === 'unstable',
        summary: variant === 'seeded' || variant === 'zero',
        metric: variant.startsWith('A01') ? 'Wq' : undefined,
      }
      return { runId: run.runId, hash: run.inputHash, variant }
    }, variant)
    const [dl] = await Promise.all([
      page.waitForEvent('download', { timeout: 120000 }),
      page.evaluate(() => window.testReport.api.download(window.testReport.ctx, 'zip')),
    ])
    await dl.saveAs(out + '/' + variant + '.zip')
    const archive = await JSZip.loadAsync(await readFile(out + '/' + variant + '.zip'))
    const info = JSON.parse(await archive.file('manifest.json').async('text'))
    assert.equal(info.runId, summary.runId)
    assert.equal(info.inputHash, summary.hash)
    const csvText = await archive.file('data/CalculationSteps.csv').async('text')
    const trace = Papa.parse(csvText, { header: true, skipEmptyLines: true })
    assert.equal(trace.errors.length, 0)
    if (variant === 'A01' || variant === 'A01-fixed')
      assert.equal(trace.data.find((t) => t.metricId === 'Wq').displayValue, variant === 'A01' ? '16' : '8')
    if (variant === 'zero')
      assert.equal(trace.data.find((t) => t.metricId === 'meanWait').displayValue, 'N/A')
    if (variant === 'seeded') assert.equal(info.replication, 2)
    const md = await archive.file(/QA2-.*\.md$/)[0].async('text')
    if (variant === 'grid') assert.ok(md.includes('Synthetic study criterion') && md.includes('service · 4'))
    if (variant === 'unstable') assert.ok(md.includes('NO_STEADY_STATE'))
    for (const { name, sha256 } of info.files) {
      const bytes = await archive.file(name).async('nodebuffer')
      assert.equal(createHash('sha256').update(bytes).digest('hex'), sha256)
      if (name.endsWith('.pdf') || name.endsWith('.docx') || name.endsWith('.xlsx'))
        await writeFile(out + '/' + variant + name.slice(name.lastIndexOf('.')), bytes)
    }
    console.log('C03 variant checked', summary.variant, summary.runId)
  }
} finally {
  await browser.close()
  await srv.close()
}
