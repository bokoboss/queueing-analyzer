import { useMemo, useState } from 'react'
import { seconds, tick } from './des/clock'
import { ArrowLeft, Calculator, Clipboard, Download, SlidersHorizontal } from 'lucide-react'
import katex from 'katex'
import {
  preview,
  sectionTitles,
  summarySections,
  download,
  downloadComparison,
  chartSvg,
  aiText,
  type Format,
  type ReportContext,
} from './report'
import { selectedSteps } from './report/types'
import { scenarioLabel } from './scenarioLabel'
import { translate, Option, Select, Dialog, Warning, Table, Pages } from './ui'
import { display, type TraceStep } from './trace'
import type { ComparisonRow } from './domain'
import './report-view.css'

export const formats: Record<Format, string> = {
  pdf: 'PDF · A4',
  docx: 'Word (.docx)',
  xlsx: 'Excel (.xlsx)',
  md: 'Markdown (.md)',
  csv: 'CSV · Ledger',
  json: 'JSON · Project + run',
  svg: 'SVG · Chart',
  png: 'PNG · Chart',
  zip: 'ZIP · All files',
  ai: 'AI · Markdown',
}

function reportSections(ctx: ReportContext) {
  const titles = sectionTitles(ctx.en)
  const available = ctx.summary ? summarySections : titles.map((_, i) => i + 1)
  const selected = available.filter((n) => !ctx.sections || ctx.sections.includes(n))
  return { titles, available, selected, count: selected.length + ' / ' + available.length }
}

function focusReportTarget(id: string) {
  const target = document.getElementById(id)
  target?.focus({ preventScroll: true })
  target?.scrollIntoView({ block: 'start' })
}

export function ReportOptionsButton({ ctx }: { ctx: ReportContext }) {
  const t = translate(!!ctx.en)
  const { count } = reportSections(ctx)
  return (
    <button
      className="outline report-shortcut"
      data-testid="report-options"
      aria-controls="report-options"
      onClick={() => {
        const controls = document.querySelector<HTMLDetailsElement>('#report-controls')
        if (controls) controls.open = true
        focusReportTarget('report-options')
      }}
    >
      <SlidersHorizontal />
      {t('ตัวเลือกรายงาน', 'Report options')}
      <span>{count}</span>
    </button>
  )
}

// The cover, equations and results follow the trace filter. Spillback and statistics retain their own data.
function calculationFor(ctx: ReportContext, chapter: number) {
  const defaults: Record<number, string | undefined> = ctx.run.des
    ? {
        1: ctx.run.des.statistics.random ? 'peak.p95' : 'peakM',
        9: 'arrivals',
        14: ctx.run.des.statistics.random ? 'risk' : 'meanWait',
        15: 'exceed',
        16: 'timeX.p95',
      }
    : { 1: 'Wq', 9: 'rho', 14: 'Lq', 16: 'Q95' }
  const id =
    chapter === 1 || chapter === 9 || chapter === 14 ? (ctx.metric ?? defaults[chapter]) : defaults[chapter]
  return id && ctx.run.trace.find((step) => step.stepId === id)
}

export function ReportView({
  ctx,
  config,
  apply,
  inspect,
  exporting,
}: {
  ctx: ReportContext
  config: Format
  apply: (ctx: Partial<ReportContext>, format?: Format) => void
  inspect: (id: string) => void
  exporting: () => void
}) {
  const t = translate(!!ctx.en),
    s = ctx.project.scenarios.find((a) => a.id === ctx.run.scenarioId)!
  const { titles, selected, available, count } = reportSections(ctx)
  const [expanded, expand] = useState(() => window.matchMedia('(min-width: 981px)').matches)
  const parts = useMemo(() => preview(ctx), [ctx])
  const img = useMemo(() => chartSvg(ctx), [ctx])
  const summary = ctx.summary
  const quickLabels = [
    t('ภาระงาน ρ', 'Load ρ'),
    t('รอเฉลี่ย Lq', 'Waiting Lq'),
    t('รวมเฉลี่ย L', 'In system L'),
    t('เวลารอ Wq (วิ.)', 'Wait Wq (s)'),
    t('เวลารวม W (วิ.)', 'Total W (s)'),
  ]
  return (
    <>
      <aside
        id="report-options"
        tabIndex={-1}
        className="panel controls report-options"
        aria-label={t('ตัวเลือกรายงาน', 'Report options')}
      >
        <div className="spread subhead">
          <h2>{t('ตัวเลือกรายงาน', 'Report options')}</h2>
          <SlidersHorizontal />
        </div>
        <Select
          name={t('ขอบเขต', 'Scope')}
          value={summary ? 'summary' : 'detail'}
          items={{
            summary: t('สรุปผล TIA', 'TIA summary'),
            detail: t('รายงานการคำนวณฉบับเต็ม', 'Detailed calculations'),
          }}
          set={(v) => apply({ summary: v === 'summary', sections: undefined, metric: undefined })}
        />
        <details id="report-controls" open={expanded} onToggle={(event) => expand(event.currentTarget.open)}>
          <summary>{t('รูปแบบ วิธีคำนวณ และหัวข้อ', 'File type, calculations and sections')}</summary>
          <Select
            name={t('รูปแบบเอกสาร', 'File type')}
            value={config}
            set={(v) => apply({}, v)}
            items={formats}
          />
          <Select
            name={t('วิธีคำนวณ', 'Trace scope')}
            value={ctx.metric ?? ''}
            set={(x) => apply({ metric: x || undefined })}
            items={Object.fromEntries([
              ['', t('ผลทั้งหมด', 'All results')],
              ...ctx.run.trace.map((x) => [x.stepId, ctx.en ? x.en : x.th]),
            ])}
          />
          <h3>
            {t('ส่วนที่รวมในรายงาน', 'Included sections')}
            <span aria-live="polite" aria-atomic="true">
              {count}
            </span>
          </h3>
          <div className="report-bulk">
            <button className="outline" onClick={() => apply({ sections: undefined })}>
              {t('เลือกทั้งหมด', 'Select all')}
            </button>
            <button className="outline" disabled={!selected.length} onClick={() => apply({ sections: [] })}>
              {t('ล้างการเลือก', 'Clear all')}
            </button>
          </div>
          {!parts.length && <Warning>{t('เลือกอย่างน้อยหนึ่งส่วน', 'Select at least one section.')}</Warning>}
          <div className="sections">
            {available.map((n) => (
              <Option
                key={n}
                checked={selected.includes(n)}
                label={String(n).padStart(2, '0') + ' ' + titles[n - 1]}
                set={(on) => apply({ sections: on ? [...selected, n] : selected.filter((x) => x !== n) })}
              />
            ))}
          </div>
          <button
            className="outline full report-preview-link"
            disabled={!parts.length}
            onClick={() => focusReportTarget('report-preview')}
          >
            {t('ดูตัวอย่างที่เลือก', 'View selected sections')} · {count}
          </button>
          <button className="primary full" disabled={!parts.length} onClick={exporting}>
            <Download />
            {t('ส่งออกรายงาน', 'Export report')}
          </button>
          <small>
            {t(
              'ตารางตัวอย่างแสดงได้ถึง 10 แถว ข้อมูลดิบครบใน ZIP',
              'Preview tables show up to 10 rows. ZIP contains full raw data.',
            )}
          </small>
        </details>
      </aside>
      <div className="stack">
        {!parts.length && !expanded && (
          <Warning>{t('เลือกอย่างน้อยหนึ่งส่วน', 'Select at least one section.')}</Warning>
        )}
        {parts.map((p, index) => {
          const calculation = calculationFor(ctx, p.number)
          return (
            <article className="sheet panel" data-section={p.number} key={p.number}>
              <div className="spread">
                <small>
                  SITE ACCESS　/　{scenarioLabel(s, ctx.en)}　·　{String(p.number).padStart(2, '0')}
                </small>
                <span className="warn">{t('ร่างเพื่อทบทวน', 'Draft for review')}</span>
              </div>
              <h2 id={index === 0 ? 'report-preview' : undefined} tabIndex={-1}>
                {p.title}
              </h2>
              {p.paragraphs.slice(0, p.number === 1 ? 2 : undefined).map((a, i) => (
                <p key={i}>{a}</p>
              ))}
              {p.tables.map((a, i) => (
                <div key={i}>
                  {a.name && <h4>{a.name}</h4>}
                  {(p.number === 1 || (p.number === 14 && summary)) &&
                  a.rows.length === 1 &&
                  a.headers.length === 5 ? (
                    <dl className="report-highlights">
                      {a.headers.map((name, index) => {
                        const value = a.rows[0][index]
                        return (
                          <div key={name}>
                            <dt>{ctx.run.quick ? quickLabels[index] : name}</dt>
                            <dd>{typeof value === 'number' ? display(value) : (value ?? '—')}</dd>
                          </div>
                        )
                      })}
                    </dl>
                  ) : (
                    <Table
                      head={a.headers}
                      rows={
                        p.number === 9
                          ? a.rows.map(([id, eq]) => [
                              id,
                              <span
                                dangerouslySetInnerHTML={{
                                  __html: katex.renderToString(String(eq), {
                                    trust: false,
                                    strict: 'ignore',
                                    throwOnError: false,
                                  }),
                                }}
                              />,
                            ])
                          : a.rows
                      }
                    />
                  )}
                </div>
              ))}
              {p.number === (parts.some((a) => a.number === 1) ? 1 : 14) && (
                <img
                  alt={t('กราฟผลการคำนวณ', 'Results chart')}
                  src={'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(img)}
                />
              )}
              {p.number === 1 && p.paragraphs.slice(2).map((a, i) => <p key={i}>{a}</p>)}
              {calculation && (
                <button className="outline report-calculation" onClick={() => inspect(calculation.stepId)}>
                  <Calculator />
                  {t('วิธีคำนวณ', 'Calculation details')} · {ctx.en ? calculation.en : calculation.th}
                </button>
              )}
              <div className="sheet-foot spread">
                <small>
                  {ctx.project.name}　/　{s.gateId}　/　{s.start}
                </small>
                <small>{ctx.run.runId}</small>
              </div>
            </article>
          )
        })}
      </div>
    </>
  )
}
export function Exports({ ctx, format, close }: { ctx: ReportContext; format: Format; close: () => void }) {
  const [busy, set] = useState(''),
    [error, fail] = useState(''),
    [ai, show] = useState(format === 'ai'),
    [redact, mask] = useState(true),
    [done, status] = useState('')
  const t = translate(!!ctx.en),
    payload = useMemo(() => (ai ? aiText({ ...ctx, redact }) : ''), [ai, redact, ctx])
  function switchPanel(next: boolean) {
    fail('')
    status('')
    mask(true)
    show(next)
    requestAnimationFrame(() => document.getElementById(next ? 'report-formats-back' : 'report-ai')?.focus())
  }
  async function act(f: Format | 'copy') {
    set(f)
    fail('')
    status('')
    try {
      if (f === 'copy') await navigator.clipboard.writeText(payload)
      else await download({ ...ctx, redact }, f)
      status(f === 'copy' ? t('คัดลอกแล้ว', 'Copied') : t('เตรียมไฟล์แล้ว', 'File prepared') + ' · ' + formats[f])
    } catch (e) {
      fail(
        f === 'copy'
          ? t('คัดลอกไม่ได้ กด Markdown เพื่อบันทึกแทนได้', 'Clipboard blocked. Choose Markdown to save a file.')
          : String(e),
      )
    } finally {
      set('')
    }
  }
  return (
    <Dialog
      title={ai ? t('ตรวจข้อความสำหรับ AI', 'AI text for a Thai report') : t('ส่งออกรายงาน', 'Export report')}
      close={() => {
        if (!busy) close()
      }}
      wide
    >
      <div className="report-export">
        {ai ? (
          <>
            <button id="report-formats-back" onClick={() => switchPanel(false)} disabled={!!busy}>
              <ArrowLeft />
              {t('กลับไปเลือกรูปแบบ', 'Back to formats')}
            </button>
            <Option
              label={t('ปกปิดชื่อ ตำแหน่ง และแหล่งข้อมูลส่วนบุคคล', 'Remove names, locations and identifying sources')}
              checked={redact}
              set={(checked) => {
                mask(checked)
                fail('')
                status('')
              }}
            />
            <p>
              {t(
                'ตรวจข้อความก่อนคัดลอก ข้อมูลตัวเลขอาจระบุโครงการได้ ไม่มีการส่งออกอัตโนมัติ',
                'Review before copying. Numeric data may be identifying. Nothing is sent automatically.',
              )}
            </p>
            <div className="report-ai-actions">
              <button className="outline" disabled={!!busy} onClick={() => act('ai')}>
                <Download /> Markdown
              </button>
              <button className="primary" disabled={!!busy} onClick={() => act('copy')}>
                <Clipboard /> {t('คัดลอก', 'Copy')}
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="spread wrap">
              <h3>
                {ctx.summary
                  ? t('สรุปผล TIA', 'TIA summary')
                  : t('รายงานการคำนวณฉบับเต็ม', 'Detailed calculations')}
                {' · '}
                {reportSections(ctx).count}
              </h3>
              <small>{ctx.run.runId}</small>
            </div>
            <p>
              {t(
                'PDF, Word และ Markdown ใช้ส่วนที่เลือก ไฟล์ข้อมูลและ ZIP มีข้อมูลโครงการและผลดิบ โปรดตรวจข้อมูลส่วนบุคคลก่อนแชร์',
                'PDF, Word and Markdown use the selected sections. Data files and ZIP include project and raw records. Review before sharing.',
              )}
            </p>
            <div className="formgrid formats">
              {(Object.keys(formats) as Format[]).map((f) => (
                <button
                  data-testid={'export-' + f}
                  id={f === 'ai' ? 'report-ai' : undefined}
                  key={f}
                  className={f === format ? 'primary' : 'outline'}
                  disabled={!!busy}
                  onClick={() => (f === 'ai' ? switchPanel(true) : act(f))}
                >
                  {f === 'ai' ? <Clipboard /> : <Download />}
                  {f === 'ai' ? t('คัดลอกสำหรับ AI', 'Copy for AI') : formats[f]}
                </button>
              ))}
            </div>
          </>
        )}
        {error && <Warning>{error}</Warning>}
        <p role="status">{busy ? t('กำลังเตรียมไฟล์', 'Preparing') + ' · ' + busy : done}</p>
        {ai && <textarea readOnly aria-label="AI preview" rows={10} value={payload} />}
      </div>
    </Dialog>
  )
}
function Formula({ x, en }: { x: TraceStep; en: boolean }) {
  const t = translate(en)
  // Only engine-controlled expressions enter KaTeX. Input strings are rendered as text.
  const html = katex.renderToString(x.expression, {
    trust: false,
    strict: 'ignore',
    throwOnError: false,
    displayMode: true,
  })
  return (
    <section className="formula">
      <h3>{en ? x.en : x.th}</h3>
      <div className="math" dangerouslySetInnerHTML={{ __html: html }} />
      <p className="substitution">
        {x.substitution}　=　
        <b>
          {x.displayValue} {x.unit}
        </b>
      </p>
      <p>{en ? x.noteEn : x.noteTh}</p>
      <small>
        {t('ก่อนปัด', 'Raw')} {x.rawValue ?? 'N/A'} {x.unit} · {x.scope} · {x.stepId} · v{x.methodVersion}
      </small>
      {Object.keys(x.operands).length > 0 && (
        <Table head={[t('ตัวแปร', 'Operand'), t('ค่า', 'Value')]} rows={Object.entries(x.operands)} />
      )}
      {x.eventRefs.length > 0 && (
        <p>
          {t('หลักฐาน', 'Evidence')} · {x.eventRefs.slice(0, 24).join(', ')}
          {x.eventRefs.length > 24 ? ' … ' + x.eventRefs.length : ''}
        </p>
      )}
      {x.sourceRefs.length > 0 && <small>{x.sourceRefs.join(' · ')}</small>}
      {x.warnings.length > 0 && <Warning>{x.warnings.join(' · ')}</Warning>}
    </section>
  )
}
export function Details({
  ctx,
  metric,
  row,
  close,
  open,
}: {
  ctx: ReportContext
  metric: string
  row?: ComparisonRow
  close: () => void
  open: (id: string) => void
}) {
  const t = translate(!!ctx.en),
    steps = row?.trace ?? ctx.run.trace
  const [id, choose] = useState(
    (steps.find((x) => x.metricId === metric || x.stepId === metric) ?? steps[0]).stepId,
  )
  const selected = steps.find((x) => x.stepId === id)!
  const s = row?.scenario ?? ctx.project.scenarios.find((x) => x.id === ctx.run.scenarioId)!
  const related = selectedSteps({ ...ctx, run: { ...ctx.run, trace: steps }, metric: id }).filter(
    (x) => x !== selected,
  )
  const des = row ? undefined : ctx.run.des
  const [error, set] = useState('')
  return (
    <Dialog title={t('วิธีคำนวณ', 'Calculation details')} close={close} wide>
      <small>
        {scenarioLabel(s, ctx.en)} / {s.gateId} · {s.start} · {row?.runId ?? ctx.run.runId} ·{' '}
        {des ? '#' + des.replication : ''}
      </small>
      <Select
        name={t('ผลที่ตรวจสอบ', 'Result')}
        value={id}
        set={choose}
        items={Object.fromEntries(steps.map((x) => [x.stepId, (ctx.en ? x.en : x.th) + ' · ' + x.scope]))}
      />
      <Formula x={selected} en={!!ctx.en} />
      <p>
        {s.mode === 'des'
          ? 'DES · ' +
            s.des.arrival.kind +
            ' / ' +
            s.des.service.kind +
            ' · ' +
            s.des.queue +
            ' · ' +
            s.des.lanes +
            ' · [0, ' +
            seconds(tick(s.des.duration)) +
            ') s'
          : s.quick.model}{' '}
        · {s.sourceType} · {s.mode === 'quick' ? s.quick.origin : s.source}
      </p>
      {related.length > 0 && (
        <details open>
          <summary>
            {t('ขั้นคำนวณที่เกี่ยวข้อง', 'Dependencies')} ({related.length})
          </summary>
          {related.map((x, i) => (
            <Formula x={x} key={i} en={!!ctx.en} />
          ))}
        </details>
      )}
      {des && (
        <details>
          <summary>{t('ตัวอย่างหลักฐานรายคันและช่วงล้น', 'Vehicle and spillback evidence')}</summary>
          <Pages
            data={des.vehicles}
            head={['ID', 'Arrival (s)', 'Start (s)', 'Exit (s)', 'Wait (s)', 'Status']}
            row={(v) => [v.id, v.arrival, v.start, v.departure, v.wait, v.status]}
          />
          <Pages
            data={des.intervals}
            head={['Start', 'End', 'Duration (s)']}
            row={(v) => [v.start, v.end, v.duration]}
          />
        </details>
      )}
      <details>
        <summary>{t('ข้อมูลและแหล่งที่มา', 'Inputs and sources')}</summary>
        <pre>{JSON.stringify({ sources: s.sources, inputs: s[s.mode] }, null, 2)}</pre>
      </details>
      {!row && ctx.run.quick && (
        <details>
          <summary>{t('เอกสารอ้างอิง', 'References')}</summary>
          {ctx.run.quick.references.map((ref) => (
            <p key={ref}>{ref}</p>
          ))}
          <p>{s.quick.origin}</p>
        </details>
      )}
      <p>
        {t(
          'ตรวจซ้ำด้วยข้อมูลสังเคราะห์ในชุดทดสอบ ขอบเขตตามแบบจำลองที่เลือก ยังไม่ตรวจสอบภาคสนาม',
          'Synthetic verification cases only. Model scope applies. Field validation pending.',
        )}
      </p>
      {row ? (
        <div className="actions trace-actions">
          <button
            className="outline"
            onClick={() => downloadComparison(ctx, row, id).catch((e) => set(String(e)))}
          >
            <Download /> Markdown
          </button>
        </div>
      ) : (
        <div className="actions trace-actions">
          <button
            className="outline"
            onClick={() =>
              download({ ...ctx, metric: id, summary: false, sections: undefined }, 'md').catch((e) =>
                set(String(e)),
              )
            }
          >
            <Download /> Markdown
          </button>
          <button
            className="primary"
            onClick={() => {
              open(id)
              // Wait until the native dialog has restored its focus, including when reopening the same metric.
              requestAnimationFrame(() => focusReportTarget('report-preview'))
            }}
          >
            {t('เปิดในรายงาน', 'View in report')}
          </button>
        </div>
      )}
      {error && <Warning>{error}</Warning>}
    </Dialog>
  )
}
