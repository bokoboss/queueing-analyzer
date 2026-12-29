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

/** Independent spreadsheet cross-checks. Cached results are copied from the run, never used as inputs. */
function checks(book: Workbook, ctx: ReportContext) {
  const { des: d, quick: q } = ctx.run
  const checks: [string, string, number][] = []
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
    ])
    if (m.meanWait != null && m.sampleSize)
      checks.push(['Mean wait (s)', refs.get('sumWait') + '/' + refs.get('sampleSize'), m.meanWait])
    if (d.intervals.length)
      checks.push([
        'Time in exceedance (s)',
        "SUM('Spillback Events'!C2:C" + (d.intervals.length + 1) + ')',
        m.exceed,
      ])
  }
  if (q) {
    const ref = "'Service Parameters'!B3"
    checks.push(
      [
        'Service rate (/h)',
        "IF(ISNUMBER('Service Parameters'!B6),'Service Parameters'!B6,3600/" + ref + ')',
        q.mu,
      ],
      ['Capacity (/h)', "'Service Parameters'!B4*'Service Parameters'!B5", q.capacity],
    )
  }
  const data = table(
    'Formula Checks',
    ['Check', 'Engine', 'Workbook', 'Difference'],
    checks.map(([label, , v]) => [label, v, null, null]),
  )
  const tab = sheet(book, data)
  checks.forEach(([, formula, result], i) => {
    const n = i + 2
    tab.getCell('C' + n).value = { formula, result }
    tab.getCell('D' + n).value = { formula: 'C' + n + '-B' + n, result: 0 }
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
