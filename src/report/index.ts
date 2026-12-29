import type { Format, ReportContext } from './types'
import { selectedSteps, scenarioOf } from './types'
import { chartSvg, png } from './chart'
import { aiText, csv, markdown } from './text'
import { registers, traceTable, vehicleTable } from './register'
import { inputHash, scenarioSchema } from '../domain'
import license from './fonts/OFL.txt?raw'

export type { ReportContext, Format, Table, Cell, Section } from './types'
export { preview, sectionTitles, summarySections } from './model'
export { chartSvg, aiText, csv, markdown }

function asFile(text: string, mime: string) {
  return new Blob([text], { type: mime + ';charset=utf-8' })
}

function fileName(ctx: ReportContext, format: Format) {
  const id = ctx.run.runId.replace(/[^\w.-]/g, '_')
  return 'QA2-' + id + (format === 'ai' ? '-AI.md' : '.' + format)
}

async function single(ctx: ReportContext, format: Exclude<Format, 'zip'>) {
  switch (format) {
    case 'pdf':
      return (await import('./pdf')).pdf(ctx)
    case 'docx':
      return (await import('./docx')).docx(ctx)
    case 'xlsx':
      return (await import('./workbook')).workbook(ctx)
    case 'csv':
      return asFile(
        csv(ctx.run.des ? vehicleTable(ctx) : traceTable(selectedSteps(ctx)), ctx.run.runId),
        'text/csv',
      )
    case 'md':
      return asFile(markdown(ctx), 'text/markdown')
    case 'ai':
      return asFile(aiText(ctx), 'text/markdown')
    case 'json':
      return asFile(
        JSON.stringify({
          schemaVersion: 2,
          project: ctx.project,
          run: ctx.run,
          comparison: ctx.comparison ?? [],
        }),
        'application/json',
      )
    case 'png':
      return png(ctx)
    case 'svg':
      return asFile(chartSvg(ctx), 'image/svg+xml')
  }
}

async function archive(ctx: ReportContext) {
  const { default: Zip } = await import('jszip')
  const zip = new Zip()
  const files: { name: string; bytes: number; rows: number | null; runId: string; sha256: string }[] = []
  const { run } = ctx
  async function add(name: string, file: Blob, rows: number | null = null) {
    const content = new Uint8Array(await file.arrayBuffer())
    const digest = await crypto.subtle.digest('SHA-256', content)
    const sha256 = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')
    files.push({ name, bytes: content.length, rows, runId: run.runId, sha256 })
    zip.file(name, content)
  }
  for (const format of ['pdf', 'docx', 'xlsx', 'md', 'json', 'svg', 'png'] as const) {
    await add(fileName(ctx, format), await single(ctx, format))
  }
  await add('AI-redacted.md', await single({ ...ctx, redact: true }, 'ai'))
  await add('QA-Report-OFL.txt', asFile(license, 'text/plain'))
  // Keep the versioned method references locally readable after unpacking.
  const methods = import.meta.glob(
    '../../docs/{FORMULA_REGISTER,ANALYTICAL,DES,ENGINEERING_ASSUMPTIONS}.md',
    { query: '?raw', import: 'default' },
  )
  for (const [path, load] of Object.entries(methods)) {
    await add('docs/' + path.split('/').at(-1), asFile(String(await load()), 'text/markdown'))
  }
  await add(
    'docs/project-v2.schema.json',
    asFile((await import('../../docs/project-v2.schema.json?raw')).default, 'application/json'),
  )
  for (const data of registers(ctx)) {
    await add(
      'data/' + data.name.replaceAll(' ', '_') + '.csv',
      asFile(csv(data, run.runId), 'text/csv'),
      data.rows.length,
    )
  }
  zip.file(
    'manifest.json',
    JSON.stringify(
      {
        schemaVersion: 2,
        engineVersion: run.engineVersion,
        created: run.created,
        runId: run.runId,
        inputHash: run.inputHash,
        scenarioId: run.scenarioId,
        replication: run.des?.replication,
        rowPolicy:
          'Counts exclude CSV header. Run metadata identifies the selected ledger. Other replications use stored seeds.',
        report: { summary: !!ctx.summary, sections: ctx.sections, metric: ctx.metric },
        files,
      },
      null,
      2,
    ),
  )
  return zip.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 4 } })
}

export async function createFile(ctx: ReportContext, format: Format): Promise<Blob> {
  const s = scenarioOf(ctx)
  if ((await inputHash(scenarioSchema.parse(s))) !== ctx.run.inputHash) throw Error('STALE_REPORT')
  if (ctx.metric) selectedSteps(ctx)
  if (ctx.sections && !ctx.sections.length && ['pdf', 'docx', 'md', 'zip'].includes(format))
    throw Error('REPORT_EMPTY_SELECTION')
  return format === 'zip' ? archive(ctx) : single(ctx, format)
}

export async function download(ctx: ReportContext, format: Format) {
  const file = await createFile(ctx, format)
  const link = document.createElement('a')
  link.href = URL.createObjectURL(file)
  link.download = fileName(ctx, format)
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(link.href), 30000)
}
