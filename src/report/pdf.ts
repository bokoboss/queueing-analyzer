import pdfMake from 'pdfmake/build/pdfmake'
import type { Content, TDocumentDefinitions, TableCell } from 'pdfmake/interfaces'
import regular from './fonts/Regular.ttf?inline'
import bold from './fonts/Bold.ttf?inline'
import { report, reportTitle } from './model'
import type { Table, ReportContext } from './types'
import { pdfText, printable } from './print'
import { chartDataUrl } from './chart'
import { formulas, type Formula } from './math'

const green = '#166550',
  ink = '#193F36',
  muted = '#576A63'
const faces = {
  QAReport: { normal: 'Regular.ttf', bold: 'Bold.ttf', italics: 'Regular.ttf', bolditalics: 'Bold.ttf' },
}
const vfs = { 'Regular.ttf': regular.split(',')[1], 'Bold.ttf': bold.split(',')[1] }

function grid(tb: Table, section: number, equations: Map<string, Formula>): Content {
  const { widths, rows } = printable(section, tb)
  const dense = tb.headers.length > 5
  const pad = dense ? 3 : 5
  const wide = rows.some((row) => row.some((v) => v.length > 480))
  const body: TableCell[][] = [tb.headers, ...rows].map((r, i) =>
    r.map((v, j) => {
      const equation = section === 9 && i > 0 && j === 1 ? equations.get(String(tb.rows[i - 1][1])) : null
      if (equation)
        return {
          image: equation.data,
          width: Math.min(460 * widths[j], equation.width * 0.53),
          fillColor: i % 2 ? '#F6F5EF' : '#FFFFFF',
        }
      return {
        text: pdfText(v),
        fontSize: dense ? 8 : 9,
        bold: i === 0,
        fillColor: i === 0 ? green : i % 2 ? '#F6F5EF' : '#FFFFFF',
        color: i === 0 ? '#FFFFFF' : ink,
        alignment: section === 1 ? 'center' : typeof tb.rows[0][j] === 'number' ? 'right' : 'left',
        wordBreak:
          (v.length > 14 && !/[\s\u0E00-\u0E7F]/.test(v)) || /\S{28,}/.test(v) ? 'break-all' : 'normal',
      }
    }),
  )
  const available = 506 - pad * 2 * widths.length
  return {
    table: {
      widths: widths.map((v) => v * available),
      headerRows: 1,
      keepWithHeaderRows: wide ? 0 : 1,
      dontBreakRows: !wide,
      body,
    },
    layout: {
      hLineWidth: () => 0,
      vLineWidth: () => 0,
      paddingLeft: () => pad,
      paddingRight: () => pad,
      paddingTop: () => (dense ? 2 : 3),
      paddingBottom: () => (dense ? 2 : 3),
    },
    margin: [0, 3, 0, 7],
  }
}

export async function pdf(ctx: ReportContext): Promise<Blob> {
  const r = ctx.run,
    content: Content[] = []
  const sections = report(ctx, 'print')
  const chartSection = sections.some((s) => s.number === 1) ? 1 : 14
  const chart = sections.some((s) => s.number === chartSection) ? await chartDataUrl(ctx) : null
  const equations = await formulas(sections)
  for (const s of sections) {
    const cover = s.number === 1
    if (cover)
      content.push({
        text:
          'SITE ACCESS     /     ' +
          r.engineVersion +
          '     /     ' +
          (ctx.summary ? 'SUMMARY' : 'CALCULATION REPORT'),
        fontSize: 10,
        color: green,
        bold: true,
        margin: [0, 11, 0, 9],
      })
    const title: Content = {
      text: (cover ? '' : String(s.number).padStart(2, '0') + '    ') + pdfText(s.title),
      fontSize: cover ? 21 : 14,
      bold: true,
      color: cover ? ink : green,
      margin: [0, cover ? 0 : ctx.summary ? 9 : 12, 0, 4],
      headlineLevel: 1,
    }
    const body = s.paragraphs.map((p): Content => ({
      text: pdfText(p),
      wordBreak: /\S{65,}/.test(p) ? 'break-all' : 'normal',
      margin: ctx.summary ? [0, 1, 0, 2] : [0, 2, 0, 4],
    }))
    const newPage =
      (s.number === 23 && content.length) || (s.number === 2 && !ctx.summary && chartSection === 1)
    const head: Content[] = [title]
    if (body.length && s.paragraphs[0].length < 500) head.push(body.shift()!)
    content.push({ stack: head, unbreakable: true, pageBreak: newPage ? 'before' : undefined })
    content.push(...body)
    for (const tb of s.tables) {
      if (tb.name)
        content.push({
          text: pdfText(tb.name),
          fontSize: 10,
          bold: true,
          color: muted,
          margin: [0, 6, 0, 2],
          headlineLevel: 2,
        })
      content.push(grid(tb, s.number, equations))
    }
    if (s.number === chartSection && chart) content.push({ image: chart, width: 506, margin: [0, 6, 0, 7] })
  }
  if (!sections.length) throw Error('REPORT_EMPTY_SELECTION')
  const def: TDocumentDefinitions = {
    info: { title: reportTitle(ctx), author: 'Queueing Analyzer', subject: r.runId },
    pageSize: 'A4',
    pageMargins: [44, 62, 44, 50],
    header: {
      stack: [
        {
          columns: [
            { text: 'QUEUEING ANALYZER   /   ' + r.engineVersion, bold: true, color: green },
            { text: r.runId, alignment: 'right' },
          ],
          fontSize: 9,
          color: muted,
        },
        { canvas: [{ type: 'line', x1: 0, y1: 7, x2: 506, y2: 7, lineWidth: 1, lineColor: '#B79355' }] },
      ],
      margin: [44, 24, 44, 0],
    },
    footer: (page, pages) => ({
      columns: [
        { text: 'FIELD VALIDATION PENDING', color: muted },
        { text: page + ' / ' + pages, alignment: 'right', color: ink },
      ],
      fontSize: 8,
      margin: [44, 14, 44, 0],
    }),
    defaultStyle: { font: 'QAReport', fontSize: 10.5, lineHeight: 1.12, color: ink },
    pageBreakBefore: (current, following) => !!current.headlineLevel && !following.length,
    content,
  }
  return new Promise<Blob>((resolve, reject) => {
    try {
      pdfMake.createPdf(def, {}, faces, vfs).getBlob(resolve)
    } catch (err) {
      reject(err)
    }
  })
}
