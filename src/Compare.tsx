import { useState } from 'react'
import { Download, Plus, Search, SlidersHorizontal } from 'lucide-react'
import { metrics, type Criterion, type Scenario, type ComparisonRow, type Metric } from './domain'
import { optimum, type Grid, gridValues } from './design'
import { Field, Num, Select, Table, Warning, translate } from './ui'
import { display } from './trace'
import { csv } from './report'
import { saveBlob } from './store'

export function Compare({
  s,
  en,
  rows,
  evaluate,
  add,
  inspect,
  busy,
  edit,
  excluded,
}: {
  excluded: number
  s: Scenario
  en: boolean
  rows: ComparisonRow[]
  evaluate: (c: Criterion, grid?: Grid) => void
  add: (s: Scenario) => void
  inspect: (a: ComparisonRow) => void
  busy: boolean
  edit: () => void
}) {
  const t = translate(en),
    [c, change] = useState(s.criterion),
    [g, grid] = useState<Grid>({ variable: 'service', low: 3, high: 8, increment: 1 }),
    [search, open] = useState(false)
  const names: Record<Metric, string> = {
    none: t('ยังไม่กำหนดเกณฑ์', 'No criterion'),
    peakM: t('ระยะสูงสุดทุกรอบ', 'Largest peak'),
    meanWait: t('ค่ารอเฉลี่ยข้ามรอบ', 'Mean wait across runs'),
    exceed: t('เวลาล้นมากสุดต่อรอบ', 'Longest total per run'),
    p95: t('P95 ของค่าสูงสุดรายรอบ', 'P95 of run maxima'),
    risk: t('โอกาสล้นต่อรอบ', 'Run risk'),
    Wq: 'Wq',
    Lq: 'Lq',
  }
  const variables = {
    service: t('เวลาบริการคงที่สูงสุด (s)', 'Max fixed service (s)'),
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
  const common = rows.length && rows.every((r) => r.summary.storage === rows[0].summary.storage)
  const max =
    Math.max(
      1,
      ...rows.map((r) => (des ? Math.max(r.summary.peak ?? 0, r.summary.storage ?? 0) : r.summary.wait) ?? 0),
    ) * 1.13
  const best = optimum(rows, g.variable)
  const ready =
    c.metric === 'none' || (c.source.trim() && c.threshold >= 0 && (c.metric !== 'risk' || c.threshold <= 1))
  let valid = true
  try {
    gridValues(g)
  } catch {
    valid = false
  }
  const changed = rows.length > 0 && JSON.stringify(rows[0].scenario.criterion) !== JSON.stringify(c)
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
      ],
      rows: rows.map((r) => [
        r.name,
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
      ]),
    }
    saveBlob(new Blob([csv(data, rows[0].runId)], { type: 'text/csv' }), 'comparison.csv')
  }
  return (
    <>
      <aside className="panel controls">
        <div className="spread subhead">
          <h2>{t('เงื่อนไขการออกแบบ', 'Design criteria')}</h2>
          <SlidersHorizontal />
        </div>
        {excluded > 0 && (
          <p>
            {t('แยกทางเลือกคนละวิธีหรือหน่วยออก ', 'Excluded other methods or units · ')}
            {excluded}
          </p>
        )}
        <Select
          name={t('ตัวชี้วัด', 'Metric')}
          value={c.metric}
          set={(metric) => change({ ...c, metric, unit: metrics[metric][0], population: metrics[metric][1] })}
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
              unit={c.unit}
              value={c.threshold}
              set={(threshold) => change({ ...c, threshold })}
            />
            <Field
              name={t('ที่มาและฉบับ', 'Source and edition')}
              value={c.source}
              set={(source) => change({ ...c, source })}
            />
            <Select
              name={t('สถานะ', 'Review')}
              value={c.status}
              set={(status) => change({ ...c, status })}
              items={{ draft: t('ร่าง', 'Draft'), reviewed: t('ทบทวนแล้ว', 'Reviewed') }}
            />
          </>
        ) : (
          <p>
            {t(
              'แสดงผลเชิงปริมาณ เลือกเกณฑ์พร้อมที่มาเพื่อประเมินทางเลือก',
              'Quantitative results only. Set a sourced project criterion to evaluate options.',
            )}
          </p>
        )}
        <button className="outline full" onClick={() => evaluate(c)} disabled={!ready || busy}>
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
                open(false)
                grid({
                  variable,
                  ...{
                    service: { low: 3, high: 8, increment: 1 },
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
                    open(false)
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
              onClick={() => {
                open(true)
                evaluate(c, g)
              }}
            >
              <Search />
              {t('ตรวจทุกค่า', 'Scan grid')}
            </button>
            {!valid && (
              <Warning>{t('กำหนด 1–200 จุด ขั้นต้องมากกว่าศูนย์', 'Use 1–200 points and a positive step.')}</Warning>
            )}
            <small>
              {t(
                'กรณีสุ่มจะคัดกรองในชุดนำร่อง แล้วยืนยันอิสระเพียงหนึ่งตัวเลือกตามจำนวนรอบที่ตั้งไว้',
                'Stochastic grids screen on pilot streams, then independently confirm a single candidate at the fixed sample size.',
              )}
            </small>
            <small>
              {t(
                'ใช้เกณฑ์เดียวกันทั้งชุด ค่าที่ดีที่สุดจำกัดเฉพาะจุดที่ทดสอบ',
                'One criterion for this set. Best only among tested points.',
              )}
            </small>
          </>
        )}
        <button className="outline full" onClick={edit}>
          {t('แก้ไขข้อมูลกรณีฐาน', 'Edit active scenario')}
        </button>
      </aside>
      <div className="stack">
        {changed && (
          <Warning>
            {t(
              'เกณฑ์ที่แก้ยังไม่ถูกนำไปใช้ โปรดเปรียบเทียบใหม่',
              'Unapplied criteria. Compare again to update results.',
            )}
          </Warning>
        )}
        {rows.length > 0 && (
          <>
            <section className="card panel bars">
              <div className="spread wrap">
                <h2>
                  {des ? t('ระยะครอบครองสูงสุด', 'Maximum occupied length') : t('เวลารอเฉลี่ย', 'Mean wait')}
                </h2>
                <small>
                  {des && common
                    ? t('แนวจำกัดพื้นที่', 'Storage') + ' · ' + display(rows[0].summary.storage) + ' m'
                    : t('ฐาน', 'Baseline') + ' · ' + rows[0].name}
                </small>
              </div>
              <div className="barlist">
                {rows.map((r, i) => {
                  const v = des ? r.summary.peak : r.summary.wait,
                    storage = r.summary.storage
                  return (
                    <button key={i} className="barrow" disabled={!r.runId} onClick={() => inspect(r)}>
                      <span>{r.name}</span>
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
            <section className="card panel">
              <div className="spread wrap">
                <h2>
                  {t('ผลการวิเคราะห์', 'Analysis')} · {rows.length} {t('ทางเลือก', 'alternatives')}
                </h2>
                <button onClick={download}>
                  <Download />
                  {t('ส่งออกตาราง', 'Export CSV')}
                </button>
              </div>
              <Table
                head={[
                  t('ทางเลือก', 'Option'),
                  t('บริการ (s)', 'Service (s)'),
                  t('รอเฉลี่ย (s)', 'Wait (s)'),
                  ...(des ? [t('สูงสุด (m)', 'Peak (m)'), t('ล้นเฉลี่ย (min)', 'Exceed (min)')] : []),
                  (names[rows[0].metric as Metric] ?? rows[0].metric) + ' (' + rows[0].unit + ')',
                  'Δ',
                  'Δ %',
                  t('เกณฑ์โครงการ', 'Criterion'),
                ]}
                rows={rows.map((r) => [
                  <button disabled={!r.runId} onClick={() => inspect(r)}>
                    {r.name}
                  </button>,
                  r.summary.service,
                  r.summary.wait,
                  ...(des ? [r.summary.peak, r.summary.exceed == null ? null : r.summary.exceed / 60] : []),
                  <span>
                    {display(r.value)}
                    {r.ci && <small> [{r.ci.map((x) => display(x)).join(', ')}]</small>}
                  </span>,
                  r.delta,
                  r.percent,
                  <span className={['exceeds', 'unsupported'].includes(r.assessment) ? 'warn' : ''}>
                    {outcome[r.assessment]}
                    {r.reason && <small> · {r.reason}</small>}
                  </span>,
                ])}
              />
              <p>
                {t(
                  'ส่วนต่างเทียบแถวแรก ฐานศูนย์ไม่แสดงร้อยละ ค่าล้นเฉลี่ยใช้ระยะเวลารวมต่อรอบ',
                  'First row is baseline. No relative change for zero baseline. Exceedance is mean total duration per run.',
                )}
              </p>
              {actualGrid && search && !changed && (
                <div className="notice">
                  {best ? (
                    <div className="spread wrap">
                      {variables[g.variable]} · {best.testValue}
                      <button className="outline" onClick={() => add(best.scenario)}>
                        <Plus />
                        {t('บันทึกเป็นทางเลือก', 'Save as scenario')}
                      </button>
                    </div>
                  ) : (
                    t('ไม่มีจุดที่ยืนยันว่าผ่านในชุดที่ตรวจ', 'No tested point confirmed to meet the criterion.')
                  )}
                </div>
              )}
            </section>
          </>
        )}
      </div>
    </>
  )
}
