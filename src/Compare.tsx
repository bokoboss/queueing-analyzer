import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Download, Plus, Search, SlidersHorizontal } from 'lucide-react'
import type { Criterion, Scenario, ComparisonRow, Metric } from './domain'
import { appliedGrid, freshCriterion, optimum, type Grid, gridValues } from './design'
import { Field, Num, Select, Table, Warning, translate } from './ui'
import { display } from './trace'
import { csv } from './report'
import { saveBlob } from './store'
import { rowLabel } from './scenarioLabel'

interface ComparisonProps {
  excluded: number
  chooseMethod: (mode: Scenario['mode']) => void
  s: Scenario
  en: boolean
  rows: ComparisonRow[]
  evaluate: (c: Criterion, grid?: Grid) => void
  add: (s: Scenario) => void
  inspect: (a: ComparisonRow) => void
  busy: boolean
  edit: () => void
  onDraftChange: () => void
}
export function Compare(props: ComparisonProps) {
  return <ComparisonForm key={props.s.id + props.s.mode} {...props} />
}
function ComparisonForm({
  s,
  en,
  rows,
  evaluate,
  add,
  inspect,
  busy,
  edit,
  excluded,
  chooseMethod,
  onDraftChange,
}: ComparisonProps) {
  const applied = appliedGrid(rows)
  const t = translate(en),
    [c, change] = useState(s.criterion),
    [g, grid] = useState<Grid>(applied ?? { variable: 'service', low: 3, high: 8, increment: 1 })
  const names: Record<Metric, string> = {
    none: t('ยังไม่กำหนดเกณฑ์', 'No criterion'),
    peakM: t('ระยะสูงสุดทุกรอบ', 'Largest peak'),
    meanWait: t('ค่ารอเฉลี่ยข้ามรอบ', 'Mean wait across runs'),
    exceed: t('เวลาล้นมากสุดต่อรอบ', 'Longest total per run'),
    p95: t('P95 ของค่าสูงสุดรายรอบ', 'P95 of run maxima'),
    risk: t('โอกาสล้นต่อรอบ', 'Run risk'),
    Wq: t('เวลารอเฉลี่ย Wq', 'Mean wait Wq'),
    Lq: t('จำนวนที่รอเฉลี่ย Lq', 'Mean queue Lq'),
  }
  const variables = {
    service: t('เวลาบริการคงที่สูงสุด (s)', 'Max fixed service (s)'),
    hourly: t('ระบายขั้นต่ำ (คัน/ชม./ช่อง)', 'Min rate (veh/h/lane)'),
    lanes: t('จำนวนช่องน้อยที่สุด', 'Minimum channels'),
    storage: t('ระยะสะสมรถน้อยที่สุด (m)', 'Minimum gross storage (m)'),
    demand: t('ตัวคูณปริมาณรถสูงสุด', 'Maximum demand factor'),
  }
  const outcome: Record<string, string> = {
    candidate: t('คัดกรองเบื้องต้น', 'Screened candidate'),
    unrated: t('ไม่มีเกณฑ์', 'Unrated'),
    pass: t('ผ่านเกณฑ์ที่ระบุ', 'Meets criterion'),
    exceeds: t('เกินเกณฑ์', 'Exceeds'),
    uncertain: t('ยังสรุปไม่ได้', 'Uncertain'),
    insufficient: t('ข้อมูลไม่พอ', 'Insufficient'),
    unsupported: t('นอกขอบเขต', 'Unsupported'),
  }
  const des = s.mode === 'des',
    actualGrid = rows.some((a) => a.testValue != null)
  const common =
    rows.length &&
    rows[0].summary.storage != null &&
    rows.every((r) => r.summary.storage === rows[0].summary.storage)
  const max =
    Math.max(
      1,
      ...rows.map((r) => (des ? Math.max(r.summary.peak ?? 0, r.summary.storage ?? 0) : r.summary.wait) ?? 0),
    ) * 1.13
  const best = optimum(rows, g.variable)
  // Keep the assessed value (including its interval) when it is also a summary column.
  const metric = rows[0]?.metric
  const showWait = metric !== 'meanWait' && metric !== 'Wq'
  const showPeak = des && metric !== 'peakM'
  const sourceError =
    c.metric === 'none'
      ? undefined
      : !c.source.trim()
        ? t(
            'ระบุที่มาของเกณฑ์ เช่น ข้อกำหนดโครงการและปีที่ใช้',
            'Enter the source, e.g. the project specification and year.',
          )
        : c.source.length > 256
          ? t('ที่มาและฉบับยาวเกิน 256 ตัวอักษร', 'Source exceeds 256 characters.')
          : undefined
  const thresholdError =
    c.metric !== 'none' &&
    (!Number.isFinite(c.threshold) || c.threshold < 0 || (c.metric === 'risk' && c.threshold > 1))
      ? c.metric === 'risk'
        ? t('ใส่สัดส่วนตั้งแต่ 0 ถึง 1', 'Enter a fraction between 0 and 1.')
        : t('ใส่ค่าตั้งแต่ 0 ขึ้นไป', 'Enter zero or a positive number.')
      : undefined
  const ready = !sourceError && !thresholdError
  const criteria = useRef<HTMLFieldSetElement>(null)
  const editingTop = useRef<number | null>(null)
  // On narrow screens results precede the form. Hiding stale results must
  // not move the field being edited off screen in browsers without scroll anchoring.
  useLayoutEffect(() => {
    if (editingTop.current === null || !criteria.current) return
    const shift = criteria.current.getBoundingClientRect().top - editingTop.current
    editingTop.current = null
    if (shift) window.scrollBy(0, shift)
  })
  const results = useRef<HTMLDivElement>(null)
  const submitted = useRef(false)
  function submit(grid?: Grid) {
    submitted.current = true
    evaluate(c, grid)
  }
  useEffect(() => {
    if (!submitted.current || !rows.length) return
    submitted.current = false
    results.current?.focus({ preventScroll: true })
    results.current?.scrollIntoView({ block: 'start' })
  }, [rows])
  let valid = g.variable !== 'hourly' || (g.low >= 3600 / 604800 && g.high <= 3600000)
  try {
    gridValues(g)
  } catch {
    valid = false
  }
  const changed =
    rows.length > 0 &&
    (JSON.stringify(rows[0].scenario.criterion) !== JSON.stringify(c) ||
      (applied &&
        (g.variable !== applied.variable ||
          g.low !== applied.low ||
          g.high !== applied.high ||
          g.increment !== applied.increment)))
  function download() {
    const data = {
      name: 'Comparison',
      headers: [
        'name',
        'service_s',
        'wait_s',
        'max_m',
        'meanExceed_s',
        'criterion',
        'value',
        'unit',
        'delta',
        'percent',
        'assessment',
        'runId',
        'inputHash',
        'pairedBaselineHash',
        'source',
        'review',
        'threshold',
        'operator',
        'population',
        'lower95',
        'upper95',
        'reason',
        'gridVariable',
        'gridLow',
        'gridHigh',
        'gridIncrement',
        'testValue',
        'baselineRunId',
        'baselineValue',
        'phase',
        'replications',
      ],
      rows: rows.map((r) => [
        rowLabel(r, en),
        r.summary.service,
        r.summary.wait,
        r.summary.peak,
        r.summary.exceed,
        r.metric,
        r.value,
        r.unit,
        r.delta,
        r.percent,
        r.assessment,
        r.runId,
        r.inputHash ?? null,
        r.pairedBaseline?.inputHash ?? null,
        r.scenario.criterion.source,
        r.scenario.criterion.status,
        r.scenario.criterion.metric === 'none' ? null : r.scenario.criterion.threshold,
        r.scenario.criterion.metric === 'none' ? null : r.scenario.criterion.operator,
        r.scenario.criterion.population,
        r.ci?.[0] ?? null,
        r.ci?.[1] ?? null,
        r.reason,
        applied?.variable ?? null,
        applied?.low ?? null,
        applied?.high ?? null,
        applied?.increment ?? null,
        r.testValue ?? null,
        r.trace.find((t) => t.stepId === 'delta')?.operands.baselineRunId ?? null,
        r.trace.find((t) => t.stepId === 'delta')?.operands.b ?? null,
        r.trace.find((t) => t.stepId === 'delta')?.operands.phase ?? null,
        r.scenario.mode === 'des' ? r.scenario.des.replications : null,
      ]),
    }
    saveBlob(new Blob([csv(data, rows[0].runId)], { type: 'text/csv' }), 'comparison.csv')
  }
  return (
    <>
      <fieldset
        className="panel controls"
        id="compare-criteria"
        aria-labelledby="criteria-heading"
        aria-busy={busy}
        tabIndex={-1}
        ref={criteria}
        onChange={(event) => {
          editingTop.current = event.currentTarget.getBoundingClientRect().top
          onDraftChange()
        }}
        disabled={busy}
      >
        <div className="spread subhead">
          <h2 id="criteria-heading">
            {busy ? t('กำลังเปรียบเทียบ…', 'Comparing…') : t('เงื่อนไขการออกแบบ', 'Design criteria')}
          </h2>
          <SlidersHorizontal />
        </div>
        <Select
          name={t('วิธีเปรียบเทียบ', 'Comparison method')}
          value={s.mode}
          set={chooseMethod}
          items={{ des: t('จำลอง', 'Simulation'), quick: t('ทฤษฎี', 'Theory') }}
        />
        {!des && (
          <small>
            {t(
              'ใช้ข้อมูลทฤษฎีของแต่ละทางเลือก แยกจากข้อมูลจำลอง',
              'Uses each scenario’s theory inputs, independent of its simulation inputs.',
            )}
          </small>
        )}
        {excluded > 0 && (
          <p>
            {t('แยกทางเลือกที่หน่วยต่างกันออก ', 'Excluded scenarios with different units · ')}
            {excluded}
          </p>
        )}
        <Select
          name={t('ตัวชี้วัด', 'Metric')}
          value={c.metric}
          set={(metric) => change(freshCriterion(metric))}
          items={
            Object.fromEntries(
              Object.entries(names).filter(([key]) => key === 'none' || des !== ['Wq', 'Lq'].includes(key)),
            ) as typeof names
          }
        />
        {c.metric !== 'none' ? (
          <>
            <Select
              name={t('เงื่อนไข', 'Operator')}
              value={c.operator}
              items={{ '<=': '≤', '<': '<' }}
              set={(operator) => change({ ...c, operator })}
            />
            <Num
              name={t('ค่าที่กำหนด', 'Threshold')}
              unit={c.metric === 'Lq' ? s.quick.unit : c.unit}
              value={c.threshold}
              error={thresholdError}
              set={(threshold) => change({ ...c, threshold })}
            />
            <Field
              name={t('ที่มาและฉบับ', 'Source and edition')}
              value={c.source}
              error={sourceError}
              set={(source) => change({ ...c, source })}
            />
            <Select
              name={t('สถานะ', 'Review')}
              value={c.status}
              set={(status) => change({ ...c, status })}
              items={{ draft: t('ร่าง', 'Draft'), reviewed: t('ทบทวนแล้ว', 'Reviewed') }}
            />
            {c.metric === 'risk' && (
              <small>
                {t(
                  'ใช้สัดส่วน 0 ถึง 1 และขอบบน Wilson 95%',
                  'Use a fraction from 0 to 1. The upper 95% Wilson bound controls acceptance.',
                )}
              </small>
            )}
          </>
        ) : (
          <p>
            {t(
              'แสดงผลเชิงปริมาณ เลือกเกณฑ์พร้อมที่มาเพื่อประเมินทางเลือก',
              'Quantitative results only. Set a sourced project criterion to evaluate options.',
            )}
          </p>
        )}
        <button className="outline full" onClick={() => submit()} disabled={!ready || busy}>
          {t('เปรียบเทียบทุกทางเลือก', 'Compare scenarios')}
        </button>
        {des && (
          <>
            <h3>{t('ค้นหาค่าออกแบบ', 'Design search')}</h3>
            <Select
              name={t('ตัวแปร', 'Variable')}
              value={g.variable}
              items={variables}
              set={(variable) => {
                grid({
                  variable,
                  ...{
                    service: { low: 3, high: 8, increment: 1 },
                    hourly: { low: 450, high: 1200, increment: 50 },
                    storage: { low: 20, high: 60, increment: 5 },
                    lanes: { low: 1, high: 5, increment: 1 },
                    demand: { low: 0.5, high: 2, increment: 0.25 },
                  }[variable],
                })
              }}
            />
            <div className="three">
              {(['low', 'high', 'increment'] as const).map((k, i) => (
                <Num
                  key={k}
                  name={[t('เริ่ม', 'Min'), t('สิ้นสุด', 'Max'), t('ขั้น', 'Step')][i]}
                  value={g[k]}
                  set={(n) => {
                    grid({ ...g, [k]: n })
                  }}
                />
              ))}
            </div>
            {g.variable === 'demand' && (
              <small>
                {t(
                  'คูณอัตราหรือยอดแต่ละช่วง ปัดยอดคันและขนาดกลุ่มเป็นจำนวนเต็ม',
                  'Scale rates, round counts and group size to integers.',
                )}
              </small>
            )}
            <button
              className="primary full"
              disabled={c.metric === 'none' || !ready || busy || !valid}
              onClick={() => submit(g)}
            >
              <Search />
              {t('ตรวจทุกค่า', 'Scan grid')}
            </button>
            {(c.metric === 'none' || !ready) && (
              <small className="compare-hint">
                {c.metric === 'none'
                  ? t(
                      'เลือกตัวชี้วัดและใส่ที่มาของเกณฑ์ก่อนตรวจทุกค่า',
                      'Choose a metric and enter its source before scanning.',
                    )
                  : t(
                      'ตรวจช่องที่แจ้งเตือนด้านบนก่อนเปรียบเทียบหรือตรวจทุกค่า',
                      'Correct the highlighted fields above before comparing or scanning.',
                    )}
              </small>
            )}
            {!valid && (
              <Warning>
                {t('กำหนด 1–200 จุด ขั้นต้องมากกว่าศูนย์', 'Use 1–200 points and a positive step.')}
                {g.variable === 'hourly' &&
                  t(
                    ' ตรวจอัตราระบายต่อช่องให้มากกว่า 0 และอยู่ในช่วงที่รองรับ',
                    ' Check the positive per-lane rate range.',
                  )}
              </Warning>
            )}
            <small>
              {t(
                'ผลสุ่มคัดกรองในชุดนำร่อง แล้วยืนยันอิสระหนึ่งตัวเลือก กรณีความเสี่ยงใช้จำนวนรอบที่มากกว่าระหว่างค่าที่ตั้งและค่าประมาณจากชุดนำร่อง ภายในเพดานที่ระบุ',
                'Pilot screening selects one candidate for independent confirmation. Risk confirmation uses the larger of the configured and pilot-estimated counts, subject to the run cap.',
              )}
            </small>
            {g.variable === 'storage' && !['none', 'risk', 'exceed'].includes(c.metric) && (
              <small>
                {t(
                  'เกณฑ์นี้ไม่วัดการล้นพื้นที่ ต้องตรวจเวลาเกินหรือโอกาสล้นเพื่อหาระยะที่รองรับแถวได้',
                  'This metric does not test spillback. Check exceedance duration or risk before choosing storage.',
                )}
              </small>
            )}
            <small>
              {t(
                'ใช้เกณฑ์เดียวกันทั้งชุด ค่าที่ดีที่สุดจำกัดเฉพาะจุดที่ทดสอบ',
                'One criterion for this set. Best only among tested points.',
              )}
            </small>
          </>
        )}
        <button className="outline full" onClick={edit} disabled={busy}>
          {t('แก้ไขข้อมูลกรณีฐาน', 'Edit active scenario')}
        </button>
      </fieldset>
      <div className="stack" ref={results} tabIndex={-1}>
        {changed && (
          <Warning>
            {t(
              'ยังไม่ใช้เกณฑ์หรือช่วงค้นหาที่แก้ไข โปรดเปรียบเทียบหรือค้นหาใหม่',
              'Unapplied criterion or search range. Compare or scan again to update results.',
            )}
          </Warning>
        )}
        {rows.length > 0 && !changed && (
          <>
            {actualGrid && (
              <div className="notice" role="status">
                {best ? (
                  <div className="spread wrap">
                    {variables[g.variable]} · {best.testValue}
                    <button className="outline" onClick={() => add(best.scenario)}>
                      <Plus />
                      {t('บันทึกเป็นทางเลือก', 'Save as scenario')}
                    </button>
                  </div>
                ) : rows.every((r) => r.reason.includes('NO_DEMAND')) ? (
                  t(
                    'ยังเลือกค่าที่ผ่านเกณฑ์ไม่ได้ เพราะไม่มีรถในทุกกรณีที่ทดสอบ โปรดตรวจยอดรถและช่วงเวลา',
                    'No vehicles in any test. Check the arrival counts and time window before choosing a design.',
                  )
                ) : (
                  t('ไม่มีจุดที่ยืนยันว่าผ่านในชุดที่ตรวจ', 'No tested point confirmed to meet the criterion.')
                )}
              </div>
            )}
            <section className="card panel bars">
              <div className="spread wrap">
                <h2>
                  {des ? t('ระยะครอบครองสูงสุด', 'Maximum occupied length') : t('เวลารอเฉลี่ย', 'Mean wait')}
                </h2>
                <small>
                  {des && common
                    ? t('แนวจำกัดพื้นที่', 'Storage') + ' · ' + display(rows[0].summary.storage) + ' m'
                    : t('ฐาน', 'Baseline') + ' · ' + rowLabel(rows[0], en)}
                </small>
              </div>
              <div className="barlist">
                {rows.map((r, i) => {
                  const v = des ? r.summary.peak : r.summary.wait,
                    storage = r.summary.storage
                  return (
                    <button key={i} className="barrow" disabled={!r.runId} onClick={() => inspect(r)}>
                      <span>{rowLabel(r, en)}</span>
                      <span className="barplot">
                        <span className="barfill" style={{ width: (100 * (v ?? 0)) / max + '%' }}>
                          {des && storage != null && v != null && v > storage && (
                            <span style={{ width: (100 * (v - storage)) / v + '%' }} />
                          )}
                        </span>
                        {des && storage != null && <i style={{ left: (100 * storage) / max + '%' }} />}
                      </span>
                      <b>
                        {display(v)} {des ? 'm' : 's'}
                      </b>
                    </button>
                  )
                })}
              </div>
            </section>
            <section className="card panel compare-analysis">
              <div className="spread wrap">
                <h2>
                  {t('ผลการวิเคราะห์', 'Analysis')} · {rows.length} {t('ทางเลือก', 'alternatives')}
                </h2>
                <button onClick={download} disabled={busy}>
                  <Download />
                  {t('ส่งออกตาราง', 'Export CSV')}
                </button>
              </div>
              <Table
                scrollHint={t('เลื่อนตารางแนวนอนเพื่อดูคอลัมน์ที่เหลือ', 'Scroll horizontally to see more columns')}
                head={[
                  t('ทางเลือก', 'Option'),
                  t('บริการฐาน (s)', 'Base service (s)'),
                  ...(showWait ? [t('รอเฉลี่ย (s)', 'Wait (s)')] : []),
                  ...(showPeak ? [t('สูงสุด (m)', 'Peak (m)')] : []),
                  ...(des ? [t('ล้นเฉลี่ย (min)', 'Exceed (min)')] : []),
                  (names[rows[0].metric as Metric] ?? rows[0].metric) + ' (' + rows[0].unit + ')',
                  'Δ',
                  'Δ %',
                  t('เกณฑ์โครงการ', 'Criterion'),
                ]}
                rows={rows.map((r) => [
                  <button disabled={!r.runId} onClick={() => inspect(r)}>
                    {rowLabel(r, en)}
                  </button>,
                  r.summary.service,
                  ...(showWait ? [r.summary.wait] : []),
                  ...(showPeak ? [r.summary.peak] : []),
                  ...(des ? [r.summary.exceed == null ? null : r.summary.exceed / 60] : []),
                  <span>
                    {display(r.value)}
                    {r.ci && <small> [{r.ci.map((x) => display(x)).join(', ')}]</small>}
                  </span>,
                  r.delta,
                  r.percent,
                  <span className={['exceeds', 'unsupported'].includes(r.assessment) ? 'warn' : ''}>
                    {outcome[r.assessment]}
                    {r.reason && (
                      <small>
                        {r.reason.replace(
                          'NO_DEMAND',
                          t('ไม่มีรถหรือผู้มารับบริการให้ประเมิน', 'No demand to assess'),
                        )}
                      </small>
                    )}
                  </span>,
                ])}
              />
              <p>
                {t(
                  'ส่วนต่างเทียบแถวแรก ฐานศูนย์ไม่แสดงร้อยละ ค่าล้นเฉลี่ยใช้ระยะเวลารวมต่อรอบ',
                  'First row is baseline. No relative change for zero baseline. Exceedance is mean total duration per run.',
                )}
              </p>
              {rows.some((r) => r.ci) && (
                <p>
                  {t(
                    'วงเล็บแสดงช่วงความเชื่อมั่น 95% ใช้ขอบบนพิจารณาเกณฑ์',
                    'Brackets show 95% confidence intervals. The upper bound controls acceptance.',
                  )}
                </p>
              )}
              {rows.some((r) => r.reason.includes('INDEPENDENT_CONFIRMATION')) && (
                <p>
                  {t(
                    'ผลยืนยันเทียบกรณีฐานที่คำนวณซ้ำด้วยชุดยืนยันเดียวกัน ค่าอ้างอิงแสดงเป็น x0',
                    'Confirmation differences use the baseline rerun on the same confirmation streams, marked x0.',
                  )}
                </p>
              )}
              {des && rows.some((r) => r.runId && r.summary.storage == null) && (
                <p>
                  {t(
                    'ระยะจัดเก็บแยกรายช่อง ให้ตรวจรายละเอียดรายช่องในวิธีคำนวณ',
                    'Storage varies by lane. See lane results in calculation details.',
                  )}
                </p>
              )}
            </section>
          </>
        )}
      </div>
    </>
  )
}
