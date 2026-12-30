import { display } from '../trace'
import { arrivalDescription } from '../guidedScenario'
import { appliedGrid, optimum } from '../design'
import { timeLabel, importMatches } from '../domain'
import { scenarioLabel, rowLabel } from '../scenarioLabel'
import { seconds, tick } from '../des/arrivals'
import { RNG_NAME, serviceMoments, streams } from '../des/random'
import type { ReportContext, Table, Section, Cell } from './types'
import { scenarioOf, selectedSteps, table, fields } from './types'
import {
  activeInputs,
  comparisonTable,
  importedTable,
  inputTable,
  referenceTable,
  sourceTable,
  symbolTable,
} from './register'

export function sectionTitles(en = false) {
  return en
    ? [
        'Queueing analysis',
        'Project information',
        'Purpose and scope',
        'Facility description',
        'Analysis conditions',
        'Inputs and data sources',
        'Engineering assumptions',
        'Methodology',
        'Mathematical equations',
        'Definitions and units',
        'Calculation procedure',
        'Numerical substitution',
        'Intermediate results',
        'Queueing analysis results',
        'Storage and spillback',
        'Statistical analysis',
        'Alternative scenarios',
        'Engineering interpretation',
        'Verification and quality assurance',
        'Limitations',
        'Conclusions',
        'References',
        'Appendices',
      ]
    : [
        'ผลการวิเคราะห์แถวคอย',
        'ข้อมูลโครงการ',
        'วัตถุประสงค์และขอบเขต',
        'ลักษณะจุดบริการ',
        'เงื่อนไขการวิเคราะห์',
        'ข้อมูลนำเข้าและแหล่งที่มา',
        'สมมติฐานทางวิศวกรรม',
        'วิธีวิเคราะห์',
        'สมการที่ใช้',
        'นิยามตัวแปรและหน่วย',
        'ขั้นตอนการคำนวณ',
        'การแทนค่าตัวเลข',
        'ผลระหว่างการคำนวณ',
        'ผลการวิเคราะห์แถวคอย',
        'ระยะสะสมรถและการเกินพื้นที่',
        'ผลทางสถิติ',
        'เปรียบเทียบทางเลือก',
        'การแปลผลทางวิศวกรรม',
        'การทวนสอบและควบคุมคุณภาพ',
        'ข้อจำกัด',
        'ข้อสรุป',
        'เอกสารอ้างอิง',
        'ภาคผนวก',
      ]
}

export const summarySections = [1, 2, 3, 4, 5, 6, 7, 8, 14, 15, 16, 17, 18, 19, 20, 21, 22]
const checked = (s?: string) => s || 'N/A'
const show = (n: number | null | undefined, unit = '') =>
  n == null ? 'N/A' : display(n) + (unit ? ' ' + unit : '')
const thai: Record<string, string> = {
  barrier: 'ไม้กั้น',
  ticket: 'รับหรือคืนบัตร',
  payment: 'ชำระเงิน',
  manual: 'ตรวจโดยเจ้าหน้าที่',
  other: 'อื่น ๆ',
  weekday: 'วันธรรมดา',
  weekend: 'วันหยุด',
  special: 'วันพิเศษ',
  shared: 'แถวร่วม',
  split: 'แยกตามสัดส่วน',
  shortest: 'เลือกแถวสั้นที่สุด',
  expected: 'เลือกตามเวลารอคาดหมาย',
  synthetic: 'ข้อมูลสมมติ',
  survey: 'ข้อมูลสำรวจ',
  assumption: 'ข้อสมมติ',
  user: 'ผู้ใช้ระบุ',
  default: 'ค่าเริ่มต้น',
  legacy: 'ข้อมูลรุ่นเดิม',
  constant: 'คงที่',
  poisson: 'ปัวซง',
  empirical: 'เชิงประจักษ์',
  uniform: 'สม่ำเสมอ',
  triangular: 'สามเหลี่ยม',
  gamma: 'แกมมา',
  exponential: 'เอ็กซ์โพเนนเชียล',
  lognormal: 'ล็อกนอร์มัล',
  mixture: 'ผสม',
  fixed: 'ตรึงจำนวน',
  observed: 'ตามเวลาที่บันทึก',
  profile: 'ตามช่วงเวลา',
  unrated: 'ไม่ระบุเกณฑ์',
  insufficient: 'ข้อมูลไม่พอ',
  uncertain: 'ยังสรุปไม่ได้',
  candidate: 'ผ่านการคัดกรองเบื้องต้น',
  pass: 'ผ่านเกณฑ์โครงการ',
  exceeds: 'เกินเกณฑ์',
  unsupported: 'นอกขอบเขต',
}
const label = (id: string, en?: boolean) => (en || !Object.hasOwn(thai, id) ? id : thai[id])

export function reportTitle(ctx: ReportContext) {
  const s = scenarioOf(ctx)
  if (ctx.metric) {
    const step = ctx.run.trace.find((x) => x.stepId === ctx.metric || x.metricId === ctx.metric)
    const label = step ? (ctx.en ? step.en : step.th) + ' · ' + ctx.metric : ctx.metric
    return (ctx.en ? 'Calculation details for ' : 'รายละเอียดการคำนวณ ') + label
  }
  if (ctx.run.quick)
    return (ctx.en ? 'Analytical queueing results for ' : 'ผลการวิเคราะห์ด้วยสมการ ') + ctx.run.quick.model
  if (s.direction === 'out')
    return ctx.en ? 'Queueing at the site exit' : 'ผลการวิเคราะห์แถวคอยบริเวณทางออกโครงการ'
  return ctx.en ? 'Queueing at the site entrance' : 'ผลการวิเคราะห์แถวคอยบริเวณทางเข้าโครงการ'
}

function intro(ctx: ReportContext) {
  const {
    en,
    run: { des: d, quick: q },
  } = ctx
  const s = scenarioOf(ctx)
  if (q)
    return [
      en ? q.assumptionEn : q.assumptionTh,
      'λ = ' +
        q.lambda +
        ' ' +
        s.quick.unit +
        '/h   ·   μ = ' +
        show(q.mu) +
        ' ' +
        s.quick.unit +
        '/h   ·   c = ' +
        q.c +
        '   ·   ' +
        q.scope,
      s.quick.independent
        ? (en ? 'Total arrival rate ' : 'อัตราเข้ารวม ') +
          s.quick.lambda +
          ' ' +
          s.quick.unit +
          '/h · ' +
          s.quick.c +
          (en ? ' equal lanes' : ' ช่อง แบ่งเท่ากัน')
        : '',
      (en ? 'Analytical input source ' : 'ที่มาของข้อมูลสำหรับสมการ ') + checked(s.quick.origin),
    ]
  const { arrival: a, service, lanes, initialQueue, initial } = s.des
  const duration = seconds(tick(s.des.duration))
  const desc =
    (s.guide && arrivalDescription(s, !!en)) ||
    (a.kind === 'platoon'
      ? en
        ? 'Groups of ' +
          a.group +
          ' vehicles every ' +
          a.cycle +
          ' s with ' +
          a.spacing +
          ' s spacing within each group.'
        : 'รถเข้ากลุ่มละ ' + a.group + ' คัน ทุก ' + a.cycle + ' วินาที รถในกลุ่มห่างกัน ' + a.spacing + ' วินาที'
      : (en ? 'Arrival model ' : 'รูปแบบการมาถึง ') + label(a.kind, en))
  const base = serviceMoments(service)
  const rate = base.mean > 0 ? 3600 / base.mean : null
  return [
    en
      ? 'Start ' +
        s.start +
        ' for ' +
        duration +
        ' s. ' +
        desc +
        ' Service at ' +
        lanes +
        ' lane(s), ' +
        service.kind +
        ' with a base mean of ' +
        show(base.mean, 's') +
        (rate === null ? '' : ' (' + show(rate, 'veh/h per lane') + ')') +
        '. Initial queue and service positions total ' +
        (initialQueue + initial.length) +
        ' vehicles.'
      : 'เริ่มเวลา ' +
        s.start +
        ' น. วิเคราะห์ ' +
        show(duration, 'วินาที') +
        ' ' +
        desc +
        ' มีช่องบริการ ' +
        lanes +
        ' ช่อง เวลาบริการพื้นฐานแบบ' +
        label(service.kind) +
        ' เฉลี่ย ' +
        show(base.mean, 'วินาทีต่อคัน') +
        (rate === null ? '' : ' (' + show(rate, 'คัน/ชั่วโมงต่อช่อง') + ')') +
        ' มีรถตั้งต้น ' +
        (initialQueue + initial.length) +
        ' คัน',
    (en ? 'Ledger for replication ' : 'บัญชีเหตุการณ์รอบที่ ') +
      d!.replication +
      ' / ' +
      d!.statistics.runs +
      '   ·   seed ' +
      d!.metrics.seed,
  ]
}

function highlights(ctx: ReportContext): Table {
  const {
    en,
    run: { des: d, quick: q },
  } = ctx
  if (ctx.metric) {
    const step = selectedSteps(ctx).find((t) => t.metricId === ctx.metric || t.stepId === ctx.metric)!
    return table('', en ? ['Metric', 'Value', 'Unit'] : ['ตัวชี้วัด', 'ค่าแสดงผล', 'หน่วย'], [
      [en ? step.en : step.th, step.displayValue, step.unit],
    ])
  }
  if (q)
    return table('', ['ρ', 'Lq', 'L', 'Wq (s)', 'W (s)'], [[q.rho, q.Lq, q.L, q.Wq, q.W].map((n) => show(n))])
  const stats = d!.statistics
  if (stats.random)
    return table(
      '',
      en
        ? ['Peak P50 (m)', 'Peak P95 (m)', 'Overflow runs', 'Overflow (%)']
        : ['ระยะสูงสุด P50 (ม.)', 'ระยะสูงสุด P95 (ม.)', 'รอบที่ล้น', 'ล้น (%)'],
      [[show(stats.peak.p50), show(stats.peak.p95), stats.hits + '/' + stats.runs, show(100 * stats.risk!)]],
    )
  const m = d!.metrics
  return table(
    '',
    en
      ? ['Arrivals', 'Max Q (veh)', 'Max N (veh)', 'Peak X (m)', 'Storage (m)']
      : ['ปริมาณรถเข้า', 'รอสูงสุด (คัน)', 'รวมรับบริการ (คัน)', 'ระยะสูงสุด (ม.)', 'ระยะที่จัดไว้ (ม.)'],
    [
      [
        m.arrivals,
        m.peakQ,
        m.peakN,
        show(m.peakM),
        m.lanes.some((l) => l.storage !== m.storage) ? (en ? 'By lane' : 'ดูรายช่อง') : show(m.storage),
      ],
    ],
  )
}

export function interpretation(ctx: ReportContext) {
  const {
    en,
    run: { des, quick: q },
  } = ctx
  if (q) {
    if (q.lambda === 0)
      return en
        ? 'No arrivals. These values are hypothetical and cannot establish whether the design meets a target.'
        : 'ยังไม่มีผู้มารับบริการ ค่าที่แสดงเป็นกรณีสมมติ จึงยังประเมินไม่ได้ว่าผ่านเกณฑ์หรือไม่'
    if (!q.stable)
      return en
        ? 'No steady-state mean exists. Use a finite analysis period with an explicit demand pattern.'
        : 'ไม่มีค่าเฉลี่ยในสภาวะคงตัว ควรจำลองตามรูปแบบการมาถึงในช่วงเวลาที่กำหนด'
    const text = en
      ? 'Mean wait ' + show(q.Wq, 's') + ' under the selected model.'
      : 'เวลารอเฉลี่ย ' + show(q.Wq, 'วินาที') + ' ภายใต้เงื่อนไขของแบบจำลอง'
    return (
      text +
      (q.Pblock === null
        ? ''
        : en
          ? ' The blocking probability ' + show(q.Pblock) + ' describes rejected arrivals.'
          : ' ความน่าจะเป็นที่ระบบเต็ม ' + show(q.Pblock) + ' ใช้อธิบายการปฏิเสธผู้มาใหม่')
    )
  }
  const stats = des!.statistics
  if (stats.random) {
    const unit = en ? 'm' : 'เมตร'
    const preliminary = des!.warnings.some((key) => key !== 'NO_WAIT_SAMPLE')
    return (
      (preliminary ? (en ? 'Preliminary · ' : 'ผลเบื้องต้น · ') : '') +
      stats.runs +
      (en ? (stats.runs === 1 ? ' run' : ' runs') + ' · Per-run peaks ' : ' รอบ · ระยะสูงสุดรายรอบ ') +
      'P50 ' +
      show(stats.peak.p50, unit) +
      ' · P95 ' +
      show(stats.peak.p95, unit) +
      (en ? ' · Overflow in ' : ' · พบแถวล้น ') +
      stats.hits +
      '/' +
      stats.runs +
      (en ? ' runs' : ' รอบ') +
      ' (' +
      show(100 * stats.risk!) +
      '%)'
    )
  }
  if (!des!.metrics.initial && !des!.metrics.arrivals)
    return en
      ? 'No vehicles in this run. Mean wait N/A. Storage adequacy cannot be assessed.'
      : 'ไม่มีรถในรอบนี้ เวลารอเฉลี่ย N/A จึงยังประเมินความเพียงพอของพื้นที่ไม่ได้'
  const { peakM, peakExcess, episodes, exceed, meanWait, censored } = des!.metrics
  const wait = en ? 'Mean wait ' + show(meanWait, 's') + '. ' : 'เวลารอเฉลี่ย ' + show(meanWait, 'วินาที') + ' '
  const condition =
    episodes > 0
      ? en
        ? 'Maximum overrun ' +
          show(peakExcess, 'm') +
          ' across ' +
          episodes +
          ' episodes lasting ' +
          show(exceed, 's') +
          ' in total.'
        : 'เกินแนวจำกัดสูงสุด ' +
          show(peakExcess, 'เมตร') +
          ' จำนวน ' +
          episodes +
          ' ครั้ง รวม ' +
          show(exceed, 'วินาที')
      : en
        ? 'The modeled queue remained within storage during measurement.'
        : 'ระยะครอบครองอยู่ภายในพื้นที่ตลอดช่วงวัดผล'
  return (
    wait +
    (en
      ? 'Peak occupied length ' + show(peakM, 'm') + '. '
      : 'ระยะครอบครองสูงสุด ' + show(peakM, 'เมตร') + ' ') +
    condition +
    (censored
      ? (en ? ' Follow-up incomplete for ' : ' สิ้นสุดการติดตามขณะที่ยังมีรถค้าง ') +
        censored +
        (en ? ' vehicles.' : ' คัน')
      : '')
  )
}

function appendix(ctx: ReportContext, limit: number) {
  const {
    en,
    run: { des: d, quick: q },
  } = ctx
  const t = (th: string, eng: string) => (en ? eng : th)
  const tables: Table[] = []
  function ledger<T>(name: string, headers: string[], items: T[], map: (v: T) => Cell[]) {
    if (!items.length) return
    const shown = items.slice(0, limit)
    const suffix =
      shown.length < items.length
        ? ' (' +
          shown.length +
          ' / ' +
          items.length +
          t(' แถว ดูครบทุกแถวในชุด ZIP)', ' rows, see ZIP for all records)')
        : ' (' + items.length + ')'
    tables.push(table(name + suffix, headers, shown.map(map)))
  }
  if (d) {
    ledger(
      t('สรุปทุก 15 นาที ไม่รวมเวลาติดตาม', '15-minute windows excluding drainage'),
      ['t (s)', 'End (s)', 'In', 'Out', 'Reject', 'N end', 'Q max', 'X (m)', 'Over (s)'],
      d.metrics.periods,
      (r) => [r.start, r.end, r.arrivals, r.departures, r.rejected, r.residual, r.peakQ, r.peakM, r.exceed],
    )
    ledger(t('ช่วงที่เกินพื้นที่', 'Exceedance intervals'), ['Start (s)', 'End (s)', 'Δt (s)'], d.intervals, (r) => [
      r.start,
      r.end,
      r.duration,
    ])
    ledger(
      t('สรุปแต่ละรอบ', 'Replication log'),
      ['Run', 'Seed', 'In', 'Q max', 'X (m)', 'Wq (s)', 'Over (s)', 'Episodes'],
      d.summaries,
      (r) => [r.replication, r.seed, r.arrivals, r.peakQ, r.peakM, r.meanWait, r.exceed, r.episodes],
    )
    ledger(
      t('ข้อมูลรายคัน', 'Vehicle ledger'),
      ['ID', 'Class', 'Lane', 'Arrive (s)', 'Start (s)', 'Exit (s)', 'Wait (s)', 'Status'],
      d.vehicles,
      (r) => [r.id, r.classId, r.lane, r.arrival, r.start, r.departure, r.wait, r.status],
    )
    if (d.vehicles.some((v) => v.interruptions.length))
      ledger(
        t('การหยุดบริการ', 'Service interruptions'),
        ['ID', 'Start (s)', 'End (s)', 'Δt (s)'],
        d.vehicles.flatMap((v) => v.interruptions.map((i) => [v.id, i.start, i.end, i.duration])),
        (r) => r,
      )
    ledger(
      t('ประวัติเหตุการณ์', 'Event ledger'),
      ['ID', 'Time (s)', 'Event', 'Vehicle', 'Lane'],
      d.events,
      (r) => [r.id, r.time, r.kind, r.vehicleId, r.lane],
    )
    ledger(
      t('สถานะระหว่างเหตุการณ์', 'State intervals'),
      ['t (s)', 'End (s)', 'Q', 'N', 'X (m)', 'In', 'Out', 'Over (m)'],
      d.history,
      (r) => [r.time, r.end, r.q, r.n, r.x, r.arrivals, r.departures, r.excess],
    )
    if (d.metrics.peakTimes.length)
      ledger(t('เวลาที่เกิดค่าสูงสุด', 'Peak times'), ['t (s)'], d.metrics.peakTimes, (time) => [time])
  }
  if (q?.pn.length)
    tables.push(
      table(
        t('การแจกแจงจำนวนในระบบ', 'Occupancy distribution'),
        ['N', 'P(N)'],
        [...q.pn.map((v, i) => [i, v]), ['> ' + (q.pn.length - 1), q.tail]],
      ),
    )
  for (const series of q?.recurrence ?? [])
    ledger(
      series.series,
      ['i', 'Value'],
      series.values.map((v, i) => [i, v]),
      (v) => v,
    )
  ledger(
    t('ดัชนีการคำนวณ', 'Trace index'),
    ['Step', 'Method', 'Scope', 'Sources', 'Events'],
    selectedSteps(ctx),
    (r) => [r.stepId, r.methodVersion, r.scope, r.sourceRefs.join(', '), r.eventRefs.join(', ')],
  )
  const alternatives = (ctx.comparison ?? []).flatMap((a) =>
    a.pairedBaseline ? [a, { ...a.pairedBaseline, name: t('ฐานรอบยืนยัน', 'Confirmation baseline') }] : [a],
  )
  for (const row of alternatives) {
    if (row.scenario) {
      const { des: _des, quick: _quick, demandImport: _evidence, ...meta } = row.scenario
      ledger(
        rowLabel(row, ctx.en) + ' · ' + row.runId,
        ['Input', 'Value'],
        [...fields(meta), ...fields(activeInputs(row.scenario))],
        (r) => r,
      )
    }
    if (row.trace?.length)
      ledger(
        rowLabel(row, ctx.en) + ' · ' + row.runId,
        ['ID', 'Calculation', 'Value', 'Unit'],
        row.trace,
        (r) => [r.stepId, r.substitution, r.displayValue, r.unit],
      )
  }
  return tables
}

export function report(ctx: ReportContext, target: 'preview' | 'print' | 'full' = 'full'): Section[] {
  const { project: p, run, comparison = [], en = false, summary = false } = ctx
  const s = scenarioOf(ctx)
  const { des: d, quick: q } = run
  const m = d?.metrics
  const stats = d?.statistics
  const x = {
    ...s.des,
    duration: seconds(tick(s.des.duration)),
    warmup: seconds(tick(s.des.warmup)),
    drain: seconds(tick(s.des.drain)),
  }
  const byLane = m?.lanes.some((l) => l.storage !== m.storage)
  const steps = selectedSteps(ctx)
  const t = (th: string, eng: string) => (en ? eng : th)
  const names = sectionTitles(en)
  const cap = target === 'preview' ? 10 : target === 'print' ? 1200 : Infinity
  const limited = (a: Table): Table =>
    a.rows.length > cap
      ? {
          ...a,
          rows: a.rows.slice(0, cap),
          name: a.name + ' (' + cap + ' / ' + a.rows.length + t(' แถว ดูไฟล์ ZIP)', ' rows, see ZIP)'),
        }
      : a
  const parts: Section[] = []
  const include = (n: number) =>
    (!ctx.sections || ctx.sections.includes(n)) && (!summary || summarySections.includes(n))
  function add(number: number, paragraphs: string[] = [], tables: Table[] = []) {
    if (!include(number)) return
    parts.push({
      number,
      title: number === 1 ? reportTitle(ctx) : names[number - 1],
      paragraphs: paragraphs.filter(Boolean),
      tables: tables.filter((tb) => tb.rows.length).map(limited),
    })
  }
  const direction = s.direction === 'in' ? t('ขาเข้า', 'Inbound') : t('ขาออก', 'Outbound')
  const facility = t('ประตู ', 'Gate ') + s.gateId + '  ·  ' + direction + '  ·  ' + label(s.facility, en)
  const limits = t(
    'ผลคำนวณจำกัดตามข้อมูลที่ใช้ ยังไม่ได้ตรวจเทียบกับภาคสนาม ไม่ครอบคลุมผลต่อถนนสาธารณะ การรอช่องว่างเพื่อแทรกเข้ากระแสจราจร หรือผลย้อนกลับจากปลายทาง',
    'Results depend on the stated inputs. Site validation, public road impacts, gap acceptance and downstream blocking remain outside this assessment.',
  )
  const describeCriterion = (c: typeof s.criterion) =>
    c.metric === 'none'
      ? t('ไม่ได้กำหนดเกณฑ์ จึงรายงานเฉพาะค่าที่วิเคราะห์ได้', 'No criterion was supplied. Results are descriptive.')
      : [
          c.metric,
          c.operator,
          c.threshold,
          c.unit,
          '·',
          c.population,
          '·',
          c.status,
          '·',
          checked(c.source),
        ].join(' ')
  const criterion = describeCriterion(s.criterion)
  const warns = [...new Set([...(d?.warnings ?? q?.warnings ?? []), ...steps.flatMap((k) => k.warnings)])]
  const model = q?.model ?? 'DES'
  const origin = q ? checked(s.quick.origin) : label(s.sourceType, en) + ' · ' + checked(s.source || p.source)
  add(
    1,
    [
      p.name + '  /  ' + scenarioLabel(s, en) + '  /  ' + facility,
      ...(s.sourceType === 'synthetic'
        ? [t('ข้อมูลตัวอย่าง ใช้สาธิตเท่านั้น', 'Sample data for demonstration only.')]
        : []),
      ...intro(ctx),
      interpretation(ctx),
      t('ร่างเพื่อทบทวน', 'Draft for review') + '   ·   ' + run.runId + '   ·   ' + run.created,
    ],
    [highlights(ctx)],
  )
  add(2, [
    p.name + ' · ' + checked(p.location),
    t('วันที่ประเมิน ', 'Assessment date ') +
      checked(p.assessmentDate) +
      '   ·   ' +
      (q ? 's, ' + q.unit + ', ' + q.unit + '/h' : p.units) +
      '   ·   ' +
      p.rounding,
    t('ผู้ว่าจ้าง ', 'Client ') + checked(p.client) + '   ·   ' + t('ผู้ตรวจ ', 'Reviewer ') + checked(p.reviewer),
    'Project ' +
      p.projectId +
      '   /   rev ' +
      p.revision +
      '   /   scenario ' +
      s.id +
      '   /   engine ' +
      run.engineVersion,
    'inputHash ' + run.inputHash,
  ])
  add(3, [checked(p.purpose), model + '   ·   ' + scenarioLabel(s, en) + '   ·   ' + facility])
  add(4, [
    facility,
    d
      ? t('แนวอ้างอิง ', 'Reference ') +
        (s.referenceLine || t('ตำแหน่งหยุดรถที่จุดบริการตามแบบจำลอง', 'Modeled service stop line'))
      : '',
    d
      ? t('จำนวนช่องบริการ ', 'Service lanes ') +
        x.lanes +
        '   ·   ' +
        label(x.queue, en) +
        '   ·   ' +
        (byLane
          ? t('ระยะตั้งต้นก่อนปรับรายช่อง ', 'Default before lane overrides ')
          : t('ระยะสะสมรถตามแบบ ', 'Specified storage ')) +
        x.storage +
        ' m   ·   ' +
        t('ระยะเว้น ', 'Reserve ') +
        x.reserve +
        ' m'
      : t('จำนวนช่องบริการ ', 'Servers ') + s.quick.c + '   ·   ' + q!.scope,
  ])
  add(5, [
    [
      s.date,
      label(s.day, en),
      d ? s.start + ' – ' + timeLabel(s, x.duration) : s.start,
      p.timezone,
      s.phase,
      s.year,
    ]
      .filter(Boolean)
      .join('   ·   '),
    d
      ? t('ช่วงวัดผล ', 'Measurement ') +
        '[0, ' +
        x.duration +
        ') s   ·   ' +
        t('ช่วงเตรียมระบบ ', 'Warm-up ') +
        x.warmup +
        ' s   ·   ' +
        t('ติดตามหลังช่วงได้อีก ', 'Follow-up up to ') +
        x.drain +
        ' s   ·   ' +
        t('เริ่มต้น ', 'Initial ') +
        m!.initial +
        ' veh'
      : t('วิเคราะห์สมการที่อัตรามาถึงคงที่ตามเงื่อนไขเสถียรภาพ', 'Constant input rate subject to model stability.'),
  ])
  if (include(6))
    add(
      6,
      [
        origin,
        d && s.demandImport
          ? importMatches(s)
            ? t(
                'ทะเบียนนำเข้าตรงกับค่าที่ใช้ คำนวณอัตรารถจากยอดที่จัดสรร × 3,600 / วินาทีในช่วง',
                'Import matches the inputs. Rate equals allocated count × 3,600 / period seconds.',
              )
            : t(
                'ข้อมูลการมาถึงเปลี่ยนหลังนำเข้า ทะเบียนแสดงต้นฉบับเท่านั้น ใช้ตาราง Inputs ในการคำนวณ',
                'Arrival inputs changed after import. The imported rows are historical. Calculations use Inputs.',
              )
          : '',
        t(
          'แสดงค่าตามที่ป้อน ช่องว่างไม่ได้ตีความเป็นศูนย์ ใช้เฉพาะพารามิเตอร์ของรูปแบบที่เลือก',
          'Values are recorded as entered. Missing observations are not treated as zero. Only parameters of the selected models apply.',
        ),
      ],
      summary ? [] : [sourceTable(ctx), ...(d && s.demandImport ? [importedTable(s)] : []), inputTable(ctx)],
    )
  const moments = d ? serviceMoments(x.service) : undefined
  add(
    7,
    q
      ? [en ? q.assumptionEn : q.assumptionTh]
      : [
          x.geometry === 'pitch'
            ? t('ใช้ระยะครอบครองคงที่รวมช่องว่าง ', 'Fixed occupied pitch including spacing ') + x.pitch + ' m/veh'
            : t(
                'รวมความยาวรถจริงกับช่องว่างระหว่างคัน',
                'Use actual vehicle lengths and gaps between consecutive vehicles.',
              ),
          x.lossK
            ? t('ปฏิเสธรถเมื่อเต็มความจุรวมผู้รับบริการ K = ', 'Reject arrivals at total system capacity K = ') +
              x.lossK
            : t(
                'เก็บรถที่เกินพื้นที่ไว้ในแถวต้นทางและติดตามต่อ',
                'Continue tracking vehicles beyond the boundary in an upstream queue.',
              ),
          t('เวลาบริการพื้นฐาน ', 'Base service ') +
            label(x.service.kind, en) +
            '   ·   Mean ' +
            show(moments!.mean, 's') +
            '   ·   SD ' +
            show(moments!.sd, 's'),
          x.laneSpecs.some((l) => l.service || l.byClass) || x.classes.some((c) => c.service)
            ? t(
                'ใช้ค่าตามช่องและประเภทรถก่อนค่าพื้นฐาน ดูพารามิเตอร์รายชุดใน Inputs',
                'Lane and class service overrides take precedence over the base parameters. See Inputs.',
              )
            : '',
          !summary
            ? Object.entries(moments!.parameters)
                .map(([k, v]) => k + ' = ' + v)
                .join('   ·   ')
            : '',
        ],
  )
  const quickMethod = !q
    ? ''
    : !q.stable
      ? t(
          'หยุดที่การตรวจเสถียรภาพเนื่องจากอัตรามาถึงไม่น้อยกว่ากำลังบริการ',
          'Stop after the stability check because demand reaches or exceeds capacity.',
        )
      : q.model.endsWith('/K')
        ? t(
            'ปรับน้ำหนักสถานะของกระบวนการเกิดและตายในสเกลลอการิทึม ใช้อัตราผ่านจริงของผู้ที่รับเข้าระบบคำนวณเวลาตามกฎของลิตเติล',
            'Normalize birth–death weights in log space. Apply Little’s law using admitted throughput.',
          )
        : q.model.startsWith('M/M')
          ? t(
              'คำนวณ Erlang B ด้วยความสัมพันธ์เวียนเกิด แปลงเป็น Erlang C แล้วหาเวลารอจากกำลังบริการส่วนที่เหลือ',
              'Evaluate the Erlang B recurrence, convert to Erlang C and derive waiting time from spare capacity.',
            )
          : t(
              'ใช้สมการ Pollaczek–Khinchine กับโมเมนต์อันดับสองของเวลาบริการ แล้วหาจำนวนเฉลี่ยด้วยกฎของลิตเติล',
              'Apply Pollaczek–Khinchine with the service-time second moment, then Little’s law for mean counts.',
            )
  add(
    8,
    q
      ? [q.model + '   ·   ' + q.scope, quickMethod]
      : [
          t(
            'จำลองเหตุการณ์ตามเวลา หน่วยเวลา 1 มิลลิวินาที เมื่อเวลาตรงกันให้จบงานเดิม ปรับสถานะช่อง จัดรถรอก่อนรถใหม่ แล้ววัดสถานะคงที่จนถึงเหตุการณ์ถัดไป',
            'Discrete events use millisecond ticks. Complete service, update lane availability, dispatch waiting vehicles before new arrivals and measure the final state until the next event.',
          ),
          t(
            'ใช้เฉพาะรถที่มาถึงในช่วงวัดผลเพื่อคำนวณเวลารอ แยกรถตั้งต้น รถถูกปฏิเสธ และรถที่ติดตามไม่ครบ',
            'Waiting statistics use the measurement arrival cohort. Initial, rejected and censored vehicles are distinguished.',
          ),
          d && x.closures.length
            ? t(
                'ปิดช่องตามแผนเมื่อเสร็จงานปัจจุบัน เหตุขัดข้องพักงานจนเปิดช่องแล้วให้บริการตามเวลาที่เหลือ',
                'A planned closure lets the active service finish. A pause resumes the remaining service on reopening.',
              )
            : '',
          stats?.random
            ? RNG_NAME +
              ' · ' +
              x.phase +
              ' · seed ' +
              x.seed +
              ' · ' +
              Object.entries(streams)
                .map(([k, v]) => k + '=' + v)
                .join(', ')
            : '',
        ],
  )
  add(
    9,
    [],
    [
      table(
        model,
        ['ID', t('สมการ', 'Equation')],
        steps.map((r) => [r.stepId, r.expression]),
      ),
    ],
  )
  add(10, [], [symbolTable(ctx)])
  add(
    11,
    [
      t(
        'อ่านตามลำดับขั้นจากข้อมูลนำเข้าถึงค่าที่รายงาน',
        'Follow each step from entered values to reported quantities.',
      ),
    ],
    [
      table(
        '',
        en ? ['ID', 'Meaning and procedure', 'Depends on'] : ['รหัส', 'ความหมายและวิธี', 'ขั้นที่เกี่ยวข้อง'],
        steps.map((r) => [
          r.stepId,
          [en ? r.en : r.th, en ? r.noteEn : r.noteTh].filter(Boolean).join('  '),
          r.dependencies.join(', '),
        ]),
      ),
    ],
  )
  const sample =
    d?.vehicles.find((v) => !v.initial && v.arrival >= 0 && v.wait != null && v.wait > 0) ??
    d?.vehicles.find((v) => v.wait != null && !v.initial && v.arrival >= 0)
  add(
    12,
    sample
      ? [
          t('ตัวอย่างรถคันที่ ', 'Example vehicle ') +
            sample.id +
            '   ·   ' +
            sample.start +
            ' − ' +
            sample.arrival +
            ' = ' +
            sample.wait +
            ' s',
        ]
      : [],
    [
      table(
        '',
        en ? ['ID', 'Substitution'] : ['รหัส', 'การแทนค่า'],
        steps.map((r) => [r.stepId, r.substitution]),
      ),
    ],
  )
  add(
    13,
    [
      t(
        'เก็บค่าก่อนปัดไว้สำหรับตรวจซ้ำ ผลหน้าจอปัดตามกติกาของแต่ละตัวชี้วัด',
        'Raw values are retained for review. Display values use the engine’s per-metric formatting.',
      ),
    ],
    [
      table(
        '',
        en ? ['ID', 'Operands', 'Raw result', 'Unit'] : ['รหัส', 'ค่าที่ใช้', 'ผลก่อนปัด', 'หน่วย'],
        steps.map((r) => [
          r.stepId,
          Object.entries(r.operands)
            .map(([k, v]) => k + '=' + v)
            .join(', '),
          r.rawValue,
          r.unit,
        ]),
      ),
    ],
  )
  add(
    14,
    [interpretation(ctx)],
    summary
      ? [highlights(ctx)]
      : [
          table(
            model,
            en ? ['ID', 'Metric', 'Display', 'Unit'] : ['รหัส', 'ตัวชี้วัด', 'ผลลัพธ์', 'หน่วย'],
            steps.map((r) => [r.stepId, en ? r.en : r.th, r.displayValue, r.unit]),
          ),
        ],
  )
  if (m) {
    const atPeak = d!.history.find((r) => r.time === m.peakTime)
    add(
      15,
      [
        ...(stats?.random ? [t('รายละเอียดรอบที่ ', 'Selected run ') + d!.replication] : []),
        t(
          'ระยะเกินพื้นที่นับเมื่อระยะครอบครองมากกว่าระยะใช้ได้จริง รวมช่วงทับซ้อนระหว่างช่องเพียงครั้งเดียว',
          'Count exceedance only above the available length. Overlapping lane intervals count once.',
        ),
        t('เวลาที่เกินพื้นที่ ', 'Exceedance ') +
          show(m.exceed, 's') +
          '   ·   ' +
          t('ส่วนเกินสะสม ', 'Excess occupancy ') +
          show(m.excessVehicleSeconds, 'veh·s'),
        atPeak && m.peakM > 0
          ? t('ระยะสูงสุดครั้งแรกที่ ', 'First peak at ') +
            atPeak.time +
            ' s   ·   ' +
            t('เข้า ', 'In ') +
            atPeak.arrivals +
            '   ·   ' +
            t('ออก ', 'Out ') +
            atPeak.departures +
            '   ·   Q = ' +
            atPeak.q +
            '   ·   N = ' +
            atPeak.n +
            '   ·   ' +
            t('รับบริการ ', 'In service ') +
            atPeak.busy
          : '',
      ],
      [
        table(
          '',
          [t('แนวจำกัด', 'Boundary'), 'S (m)', 'X (m)', 'Over (m)', 'Time (s)', 'Episodes'],
          [m.spill, ...m.lanes, ...m.boundaries].map((b) => [
            b.name,
            byLane && b === m.spill ? t('รายช่อง', 'By lane') : b.storage,
            b.peakM,
            b.peakExcess,
            b.exceed,
            b.episodes,
          ]),
        ),
      ],
    )
  } else
    add(15, [
      t(
        'ผลสมการไม่ระบุระยะครอบครองจริงหรือช่วงที่เกินพื้นที่ ให้จำลองตามเวลาและกำหนดแนวจำกัด',
        'Analytical results do not determine physical spillback intervals. Use temporal simulation with a defined boundary.',
      ),
    ])
  if (m && stats) {
    const rows: Cell[][] = []
    for (const [key, dist] of Object.entries({
      'Q · time (veh)': m.timeQ,
      'N · time (veh)': m.timeN,
      'X · time (m)': m.timeX,
      'Q · arrivals (veh)': m.arrivalQ,
      'X · arrivals (m)': m.arrivalX,
      'Wq (s)': m.wait,
      'Peak X · runs (m)': stats.peak,
    })) {
      if (dist) rows.push([key, dist.p50, dist.p85, dist.p95, dist.p99])
    }
    add(
      16,
      [
        t(
          'ใช้ค่าน้อยที่สุดที่ความถี่สะสมถึงระดับเป้าหมาย ฐานเวลาถ่วงด้วยระยะเวลาจริงรวมช่วงว่าง ฐานรถวัดก่อนรถแต่ละคันเข้า',
          'Quantiles use the smallest value reaching the target CDF. Time weights include empty periods. Arrival states are measured before entry.',
        ),
        'n (Wq) = ' +
          m.sampleSize +
          '   ·   n (runs) = ' +
          stats.runs +
          '   ·   ' +
          t('สัดส่วนเวลาที่ล้นรอบนี้ ', 'Time fraction this run ') +
          show(m.fraction),
        stats.random
          ? t('รอบที่พบการเกินพื้นที่ ', 'Runs with exceedance ') +
            stats.hits +
            '/' +
            stats.runs +
            '   ·   Wilson 95% ' +
            (stats.wilson ? JSON.stringify(stats.wilson) : 'N/A') +
            '   ·   ' +
            t('ค่าคลาดเคลื่อน ', 'Precision ') +
            show(stats.precision) +
            '   ·   Bootstrap P95 95% (m) ' +
            (stats.p95CI ? JSON.stringify(stats.p95CI) : 'N/A') +
            '   ·   Bootstrap Wq 95% (s) ' +
            (stats.waitCI ? JSON.stringify(stats.waitCI) : 'N/A')
          : t(
              'ข้อมูลกำหนดแน่นอน ผลนี้ไม่ใช่ค่าความน่าจะเป็นภาคสนาม',
              'Deterministic outcome. No field probability is inferred.',
            ),
      ],
      [table('', [t('ฐาน', 'Population'), 'P50', 'P85', 'P95', 'P99'], rows)],
    )
  } else if (q)
    add(
      16,
      [
        t(
          'ผลจากสมการ ไม่มีการสุ่มตัวอย่าง จึงไม่มีช่วงความเชื่อมั่นจากรอบจำลอง',
          'These are model quantities. There is no empirical sample or simulation confidence interval.',
        ),
      ],
      [
        table(
          '',
          ['p', 'N', 'Q'],
          q.quantiles.map((r) => [r.p, r.N, r.Q]),
        ),
      ],
    )
  const cmp = comparisonTable(ctx)
  const grid = appliedGrid(comparison)
  let designFinding = ''
  if (grid) {
    const tested = optimum(comparison, grid.variable)
    const names = {
      service: t('เวลาบริการสูงสุด (วินาที/คัน)', 'Maximum service time (s/veh)'),
      hourly: t('อัตราระบายขั้นต่ำต่อช่อง (คัน/ชั่วโมง)', 'Minimum service rate per lane (veh/h)'),
      demand: t('ตัวคูณปริมาณรถสูงสุด', 'Maximum demand multiplier'),
      lanes: t('จำนวนช่องต่ำสุด', 'Minimum lane count'),
      storage: t('ระยะสะสมรถตามแบบต่ำสุด (ม.)', 'Minimum specified storage (m)'),
    }
    designFinding =
      t('ผลเฉพาะชุดที่ทดสอบ ', 'Within tested points only · ') +
      names[grid.variable] +
      ' · ' +
      grid.low +
      '–' +
      grid.high +
      t(' ขั้น ', ' step ') +
      grid.increment +
      ' · ' +
      (tested
        ? t('ผ่านเกณฑ์โครงการที่ ', 'Meets the project criterion at ') +
          tested.testValue +
          ' · ' +
          tested.runId +
          (tested.ci ? t(' · ขอบบน 95% ', ' · 95% upper bound ') + tested.ci[1] + ' ' + tested.unit : '')
        : t('ไม่มีจุดที่ยืนยันว่าผ่านเกณฑ์', 'No tested point confirmed to meet the criterion.'))
  }
  add(
    17,
    [
      comparison.length
        ? t(
            'ทางเลือกแรกเป็นฐาน เปอร์เซ็นต์เปลี่ยนแปลงใช้ไม่ได้เมื่อฐานเป็นศูนย์',
            'The first alternative defines the baseline parameters. A zero denominator gives no relative change.',
          )
        : t('ไม่มีทางเลือกที่คำนวณร่วมกับผลชุดนี้', 'No alternatives included with this result.'),
      comparison.length ? describeCriterion(comparison[0].scenario.criterion) : '',
      designFinding,
      comparison.some((row) => row.pairedBaseline)
        ? t(
            'รอบยืนยันคำนวณฐานใหม่ด้วยจำนวนรอบและชุดสุ่มเดียวกันกับทางเลือกที่ยืนยัน ดู x0 และรหัสฐานในตารางหลักฐาน',
            'Confirmation differences use a separate baseline with the same replication count and confirmation streams. See x0 and the baseline run ID in the evidence table.',
          )
        : '',
      grid?.variable === 'demand'
        ? t(
            'ขอบเขตการค้นหาจำกัดตามค่าที่ทดสอบ ตัวคูณความต้องการปรับยอดแต่ละช่วงแล้วปัดจำนวนรถเป็นจำนวนเต็ม',
            'Design search only covers tested points. Demand factors scale individual periods with integer counts rounded.',
          )
        : '',
    ],
    comparison.length
      ? [
          table(
            '',
            cmp.headers.filter((h) => h !== 'runId'),
            cmp.rows.map(([name, , ...r]) => [name, ...r.slice(0, -1), label(String(r.at(-1)), en)]),
          ),
          table(
            t('หลักฐานของแต่ละทางเลือก', 'Alternative evidence'),
            ['Name', 'Run', 'Test', '95% CI', 'Reason'],
            comparison.map((row) => [
              rowLabel(row, en),
              row.runId,
              row.testValue ?? null,
              row.ci?.join(' – ') ?? null,
              [
                row.reason,
                row.scenario.mode === 'des' && row.runId ? 'R = ' + row.scenario.des.replications : '',
              ]
                .filter(Boolean)
                .join(' · '),
            ]),
          ),
        ]
      : [],
  )
  const finding = d
    ? t(
        'ระยะครอบครองรวมรถที่รับบริการ เวลาที่เกินแนวจำกัดใช้ประเมินความต้องการพื้นที่เฉพาะจุด ต้องทราบแนวทางเท้าและผิวจราจรจริงจึงประเมินการกีดขวางได้',
        'Occupied length includes vehicles in service. Interpreting an overrun as an obstruction requires surveyed sidewalk and carriageway boundaries.',
      )
    : t(
        'ผลเฉลี่ยในระบบใช้ตามเงื่อนไขของสมการเท่านั้น ต้องจำลองตามเวลาหากกลุ่มรถหรือการหยุดบริการมีผลต่อการตัดสินใจ',
        'Stationary means apply under the stated assumptions. Use temporal simulation where platoons or interruptions affect design decisions.',
      )
  add(18, [finding, criterion])
  add(19, [
    m
      ? t('สมดุลรถช่วงวัดผล ', 'Measurement balance ') +
        m.initial +
        ' + ' +
        m.arrivals +
        ' − ' +
        m.departures +
        ' − ' +
        m.rejected +
        ' = ' +
        m.residual +
        ' veh   ·   ' +
        t('คงค้างหลังติดตาม ', 'Censored ') +
        m.censored
      : t(
          'ตรวจเงื่อนไขการใช้สมการตามแบบจำลองที่เลือก',
          'Applicability is checked for the selected analytical model.',
        ),
    ...warns,
    'FIELD VALIDATION PENDING   ·   ' + t('รอผู้ทบทวนและการอนุมัติรุ่น', 'Review and release approval pending'),
  ])
  add(20, [
    limits,
    t(
      'เกณฑ์โครงการต้องระบุแหล่งที่มาและให้วิศวกรตรวจทาน',
      'Project criteria require a documented source and engineering review.',
    ),
  ])
  const assessment = run.trace.find((step) => step.metricId === 'criterion')
  add(21, [
    t('กรณีหลัก ', 'Primary scenario ') + scenarioLabel(s, en) + ' · ' + run.runId,
    interpretation(ctx),
    assessment ? assessment.substitution : criterion,
    s.criterion.metric === 'risk' && stats?.precision != null && stats.precision > x.precision
      ? t(
          'ครึ่งความกว้างช่วง Wilson สูงกว่าเป้าหมาย จึงยังยืนยันผลกรณีหลักไม่ได้ ',
          'Wilson half-width exceeds the precision target for the primary scenario ',
        ) +
        show(stats.precision) +
        ' > ' +
        show(x.precision)
      : '',
    designFinding,
  ])
  const refs = referenceTable(ctx)
  add(
    22,
    [
      d
        ? t(
            'กฎการจำลองและนิยามตัวชี้วัดเป็นของแบบจำลองตามรุ่นที่ระบุ ไม่มีการอ้างเกณฑ์รับรองของหน่วยงาน',
            'Event rules and metric definitions are versioned model conventions. No regulatory threshold is implied.',
          )
        : '',
    ],
    [refs],
  )
  if (include(23))
    add(
      23,
      [
        t(
          'เวลาหน่วยวินาทีจากจุดเริ่มวัด ระยะหน่วยเมตร ค่าที่ไม่สามารถระบุได้แสดง N/A ชุด ZIP มีข้อมูลรายแถว ไฟล์ JSON และบัญชี SHA-256',
          'Times are seconds from measurement start. Lengths are metres. N/A marks unavailable values. The ZIP contains raw rows, JSON and a SHA-256 manifest.',
        ),
      ],
      appendix(ctx, cap),
    )
  return parts
}

export function preview(ctx: ReportContext) {
  return report(ctx, 'preview')
}
