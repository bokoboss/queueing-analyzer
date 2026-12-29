import { Workbook, type Worksheet } from 'exceljs'
import { registers } from './register'
import type { ReportContext, Table, Cell } from './types'
import { report } from './model'
import { table } from './types'

const forest = 'FF166550',
  ivory = 'FFF6F5EF'
const solid = (argb: string) => ({ type: 'pattern' as const, pattern: 'solid' as const, fgColor: { argb } })

function sheet(book: Workbook, data: Table) {
  const tab = book.addWorksheet(data.name, {
    views: [{ state: 'frozen', xSplit: 1, ySplit: 1 }],
    pageSetup: {
      paperSize: 9,
      orientation: 'landscape',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      printTitlesRow: '1:1',
    },
  })
  tab.columns = data.headers.map((header, index) => {
    const len = data.rows
      .slice(0, 100)
      .reduce((n, row) => Math.max(n, String(row[index] ?? '').length), header.length)
    return { header, width: Math.max(14, Math.min(72, len * 1.22 + 3)) }
  })
  const header = tab.getRow(1)
  header.font = { name: 'Tahoma', size: 10, bold: true, color: { argb: 'FFFFFFFF' } }
  header.fill = solid(forest)
  header.height = 24
  header.alignment = { vertical: 'middle', indent: 1 }
  tab.autoFilter = {
    from: { row: 1, column: 1 },
    to: { row: data.rows.length + 1, column: data.headers.length },
  }
  for (const [i, values] of data.rows.entries()) {
    const row = tab.addRow(values)
    if (data.rows.length <= 15000) {
      if (i % 2 === 1) row.fill = solid(ivory)
      row.font = { name: 'Tahoma', size: 10, color: { argb: 'FF193F36' } }
      row.alignment = { wrapText: true, vertical: 'middle' }
      const lines = values.reduce<number>(
        (n, v, index) =>
          Math.max(
            n,
            typeof v === 'string' ? Math.ceil(v.length / ((tab.getColumn(index + 1).width ?? 20) - 3)) : 1,
          ),
        1,
      )
      row.height = Math.min(380, 17 * lines + 4)
    }
  }
  return tab
}

/** Keep the check complete even when the event sheet is a bounded preview. */
export function spillCheck(events: number, periods: number) {
  return events > 0 && events <= rowLimit
    ? "SUM('Spillback Events'!C2:C" + (events + 1) + ')'
    : "SUM('Period Results'!J2:J" + (periods + 1) + ')'
}

// Cache independently evaluated formulas for readers that do not recalculate XLSX.

function checks(book: Workbook, ctx: ReportContext) {
  const { des: d, quick: q } = ctx.run
  const checks: [string, string, number, number][] = []
  if (d) {
    const m = d.metrics
    const sim = book.getWorksheet('Simulation Results')!
    const refs = new Map<string, string>()
    sim.eachRow((r, i) => refs.set(String(r.getCell(1).value), "'Simulation Results'!B" + i))
    checks.push([
      'Balance (veh)',
      refs.get('initial') +
        '+' +
        refs.get('arrivals') +
        '-' +
        refs.get('departures') +
        '-' +
        refs.get('rejected'),
      m.residual,
      m.initial + m.arrivals - m.departures - m.rejected,
    ])
    if (m.meanWait != null && m.sampleSize) {
      if (d.vehicles.length <= rowLimit) {
        const ledger = book.getWorksheet('Vehicle Records')!
        const col = ledger.getColumn(ledger.columnCount)
        const values = col.values.filter((v): v is number => typeof v === 'number')
        checks.push([
          'Mean wait (s)',
          "AVERAGE('Vehicle Records'!" + col.letter + '2:' + col.letter + (d.vehicles.length + 1) + ')',
          m.meanWait,
          values.reduce((a, b) => a + b, 0) / values.length,
        ])
      } else
        checks.push([
          'Mean wait from totals (s)',
          refs.get('sumWait') + '/' + refs.get('sampleSize'),
          m.meanWait,
          m.sumWait / m.sampleSize,
        ])
    }
    const eventSum = d.intervals.length > 0 && d.intervals.length <= rowLimit
    checks.push(
      [
        'Time in exceedance (s)',
        spillCheck(d.intervals.length, m.periods.length),
        m.exceed,
        eventSum
          ? d.intervals.reduce((a, b) => a + b.duration, 0)
          : m.periods.reduce((a, b) => a + b.exceed, 0),
      ],
      [
        'Peak length (m)',
        "MAX('Period Results'!I2:I" + (m.periods.length + 1) + ')',
        m.peakM,
        Math.max(...m.periods.map((p) => p.peakM)),
      ],
      [
        'Arrivals (veh)',
        "SUM('Period Results'!D2:D" + (m.periods.length + 1) + ')',
        m.arrivals,
        m.periods.reduce((a, p) => a + p.arrivals, 0),
      ],
    )
  }
  if (q) {
    const ref = "'Service Parameters'!B3"
    const service = book.getWorksheet('Service Parameters')!
    const mu = Number(service.getCell('B6').value) || 3600 / Number(service.getCell('B3').value)
    const refs = new Map<string, string>()
    book
      .getWorksheet('Analytical Results')!
      .eachRow((r, i) => refs.set(String(r.getCell(1).value), "'Analytical Results'!B" + i))
    checks.push(
      [
        'Service rate (/h)',
        "IF(ISNUMBER('Service Parameters'!B6),'Service Parameters'!B6,3600/" + ref + ')',
        q.mu,
        mu,
      ],
      ['Capacity (/h)', "C2*'Service Parameters'!B5", q.capacity, mu * q.c],
      ['Offered load ratio', refs.get('lambda') + '/C3', q.rho, q.lambda / (mu * q.c)],
    )
    if (q.throughput != null && q.utilization != null) {
      checks.push([
        'Throughput (/h)',
        refs.get('utilization') + '*C3',
        q.throughput,
        q.utilization * mu * q.c,
      ])
      if (q.Wq != null && q.Lq != null)
        checks.push([
          'Little Lq (' + q.unit + ')',
          'C5*' + refs.get('Wq') + '/3600',
          q.Lq,
          (q.utilization * mu * q.c * q.Wq) / 3600,
        ])
    }
  }
  const data = table(
    'Formula Checks',
    ['Check', 'Engine', 'Workbook', 'Difference'],
    checks.map(([label, , v]) => [label, v, null, null]),
  )
  const tab = sheet(book, data)
  checks.forEach(([, formula, engine, result], i) => {
    const n = i + 2
    tab.getCell('C' + n).value = { formula, result }
    tab.getCell('D' + n).value = { formula: 'C' + n + '-B' + n, result: result - engine }
  })
}

const rowLimit = 50000,
  textLimit = 32000
function bounded(data: Table): Table {
  const rows = data.rows.slice(0, rowLimit)
  if (rows.some((r) => r.some((v) => typeof v === 'string' && v.length > textLimit))) {
    return {
      ...data,
      rows: rows.map((row) =>
        row.map((v) => (typeof v === 'string' && v.length > textLimit ? '[See full CSV in ZIP]' : v)),
      ),
    }
  }
  return { ...data, rows }
}

export async function workbook(ctx: ReportContext) {
  const book = new Workbook()
  book.creator = 'Queueing Analyzer'
  book.title = 'Queueing Analyzer ' + ctx.run.runId
  book.created = new Date(ctx.run.created)
  book.calcProperties.fullCalcOnLoad = true
  const index: Cell[][] = []
  const tabs: Worksheet[] = []
  const summary = report(ctx, 'preview').flatMap((section) =>
    section.paragraphs.map((p) => [section.number, section.title, p]),
  )
  tabs.push(sheet(book, table('Report', ['Section', 'Title', 'Text'], summary)))
  for (const data of registers(ctx)) {
    const limited = bounded(data)
    const overflow =
      data.rows.length > rowLimit ||
      data.rows.some((r) => r.some((v) => typeof v === 'string' && v.length > textLimit))
    index.push([
      data.name,
      data.rows.length,
      limited.rows.length,
      overflow ? 'See complete CSV in ZIP' : 'Complete',
    ])
    tabs.push(sheet(book, limited))
  }
  checks(book, ctx)
  tabs.push(sheet(book, table('Contents', ['Sheet', 'Source rows', 'Included rows', 'Scope'], index)))
  for (const tab of tabs)
    tab.headerFooter.oddFooter = '&LQueueing Analyzer ' + ctx.run.runId.replaceAll('&', '&&') + '&R&P / &N'
  const buf = await book.xlsx.writeBuffer()
  return new Blob([new Uint8Array(buf)], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  })
}
