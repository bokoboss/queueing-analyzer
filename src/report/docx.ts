import {
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
  Header,
  HeadingLevel,
  ImageRun,
  PageNumber,
  Packer,
  Paragraph,
  Table,
  TableCell,
  TableLayoutType,
  TableRow,
  TextRun,
  WidthType,
  type IParagraphOptions,
} from 'docx'
import regular from './fonts/NotoSansThai.ttf?inline'
import { report, reportTitle } from './model'
import type { ReportContext, Table as Data } from './types'
import { printable } from './print'
import { png } from './chart'
import { formulas, type Formula } from './math'

const ink = '193F36',
  green = '166550',
  secondary = '576A63'
const family = 'Noto Sans Thai'
const noBorder = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' }
const clean = (text: string) => text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
// docx declares Buffer for font files. Its browser writer takes a byte view.
const bytes = (font: string) => Uint8Array.from(atob(font.split(',')[1]), (c) => c.charCodeAt(0)) as Buffer
const run = (text: string, size = 21, color = ink, strong = false) =>
  new TextRun({
    text: clean(text),
    font: family,
    size,
    sizeComplexScript: size,
    color,
    bold: strong,
    boldComplexScript: strong,
  })
const para = (text: string, size = 21, color = ink, options: IParagraphOptions = {}, strong = false) =>
  new Paragraph({
    children: [run(text, size, color, strong)],
    spacing: { after: 95 },
    ...options,
  })

function grid(data: Data, section: number, equations: Map<string, Formula>) {
  const dense = data.headers.length > 5
  const { widths, rows } = printable(section, data)
  const columnWidths = widths.map((w) => Math.floor(w * 10000))
  return new Table({
    width: { size: 10000, type: WidthType.DXA },
    columnWidths,
    layout: TableLayoutType.FIXED,
    borders: {
      top: noBorder,
      bottom: noBorder,
      left: noBorder,
      right: noBorder,
      insideHorizontal: noBorder,
      insideVertical: noBorder,
    },
    margins: { left: dense ? 45 : 90, right: dense ? 45 : 90, top: dense ? 22 : 42, bottom: dense ? 22 : 42 },
    rows: [data.headers, ...rows].map(
      (row, i) =>
        new TableRow({
          tableHeader: i === 0,
          cantSplit: !row.some((v) => v.length > 500),
          children: row.map((value, j) => {
            const eq = section === 9 && i > 0 && j === 1 ? equations.get(String(data.rows[i - 1][1])) : null
            const ratio = eq ? Math.min(0.71, (columnWidths[j] / 15 - 15) / eq.width) : 1
            return new TableCell({
              width: { size: columnWidths[j], type: WidthType.DXA },
              shading: { fill: i === 0 ? green : i % 2 ? 'F6F5EF' : 'FFFFFF' },
              children: [
                eq
                  ? new Paragraph({
                      children: [
                        new ImageRun({
                          type: 'png',
                          data: eq.data,
                          transformation: { width: eq.width * ratio, height: eq.height * ratio },
                          altText: {
                            title: value,
                            description: String(data.rows[i - 1][1]),
                            name: 'Equation ' + i,
                          },
                        }),
                      ],
                    })
                  : para(
                      value,
                      dense ? 16 : 18,
                      i === 0 ? 'FFFFFF' : ink,
                      {
                        spacing: { after: 0, before: 0 },
                        alignment:
                          section === 1
                            ? AlignmentType.CENTER
                            : typeof data.rows[0][j] === 'number'
                              ? AlignmentType.RIGHT
                              : AlignmentType.LEFT,
                      },
                      i === 0,
                    ),
              ],
            })
          }),
        }),
    ),
  })
}

export async function docx(ctx: ReportContext) {
  const r = ctx.run
  const children: (Paragraph | Table)[] = []
  const sections = report(ctx, 'print')
  const chartSection = sections.some((s) => s.number === 1) ? 1 : 14
  const equations = await formulas(sections)
  for (const s of sections) {
    const cover = s.number === 1
    const heading = cover ? s.title : String(s.number).padStart(2, '0') + '    ' + s.title
    children.push(
      para(
        heading,
        cover ? 38 : 28,
        cover ? '000000' : green,
        {
          heading: cover ? HeadingLevel.TITLE : HeadingLevel.HEADING_1,
          keepNext: true,
          pageBreakBefore:
            (s.number === 23 && !!children.length) || (s.number === 2 && !ctx.summary && chartSection === 1),
          spacing: { before: 220, after: 90 },
        },
        true,
      ),
    )
    for (const paragraph of s.paragraphs) children.push(para(paragraph))
    for (const tb of s.tables) {
      if (tb.name)
        children.push(
          para(
            tb.name,
            19,
            secondary,
            { heading: HeadingLevel.HEADING_2, keepNext: true, spacing: { before: 90, after: 60 } },
            true,
          ),
        )
      children.push(grid(tb, s.number, equations))
    }
    if (s.number === chartSection) {
      const blob = await png(ctx)
      children.push(
        new Paragraph({
          children: [
            new ImageRun({
              type: 'png',
              data: new Uint8Array(await blob.arrayBuffer()),
              transformation: { width: 650, height: 208 },
              altText: { title: s.title, description: r.runId, name: 'Queue analysis' },
            }),
          ],
        }),
      )
    }
  }
  if (!sections.length) throw Error('REPORT_EMPTY_SELECTION')
  const doc = new Document({
    creator: 'Queueing Analyzer',
    title: reportTitle(ctx),
    description: r.runId,
    fonts: [{ name: family, data: bytes(regular) }],
    styles: { default: { document: { run: { font: family, size: 21, sizeComplexScript: 21, color: ink } } } },
    sections: [
      {
        properties: {
          page: {
            size: { width: 11906, height: 16838 },
            margin: { left: 950, right: 950, top: 1100, bottom: 1000, header: 480, footer: 410 },
          },
        },
        headers: {
          default: new Header({
            children: [
              para(
                'QUEUEING ANALYZER   /   ' + r.engineVersion + '     ·     ' + r.runId,
                17,
                green,
                { border: { bottom: { style: BorderStyle.SINGLE, color: 'B79355', size: 7, space: 5 } } },
                true,
              ),
            ],
          }),
        },
        footers: {
          default: new Footer({
            children: [
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                children: [
                  run('FIELD VALIDATION PENDING     /     ', 16, secondary),
                  new TextRun({
                    font: family,
                    size: 16,
                    children: [PageNumber.CURRENT, ' / ', PageNumber.TOTAL_PAGES],
                  }),
                ],
              }),
            ],
          }),
        },
        children,
      },
    ],
  })
  return Packer.toBlob(doc)
}
