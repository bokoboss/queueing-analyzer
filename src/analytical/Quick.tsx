import { useEffect, useMemo, useRef, useState } from 'react'
import {
  BarChart3,
  ChevronRight,
  CircleHelp,
  Clock3,
  Database,
  Gauge,
  ListOrdered,
  SlidersHorizontal,
  Timer,
  Calculator,
} from 'lucide-react'
import { init, use } from 'echarts/core'
import { BarChart } from 'echarts/charts'
import { GridComponent, TooltipComponent } from 'echarts/components'
import { SVGRenderer } from 'echarts/renderers'
import katex from 'katex'
import { Field, Select, Table, Warning, translate, type Translate } from '../ui'
import { display, displayEstimate, type TraceStep } from '../trace'
import {
  analyze,
  exampleQuick,
  models,
  presets,
  quickSchema,
  sensitivity,
  type QuickInput,
  type QuickResult,
  type SensitivityPoint,
} from './index'
import './quick.css'
import { modelLabels, serviceInput, serviceRate } from './guide'
import { GuideDialog } from './guideDialog'
import { startWorker } from '../workerClient'
import './guide.css'

use([BarChart, GridComponent, TooltipComponent, SVGRenderer])

interface QuickProps {
  editOnOpen?: boolean
  onSimulation?: () => void
  busy?: boolean
  input: QuickInput
  onChange: (input: QuickInput) => void
  result?: QuickResult
  en: boolean
  inspect: (id: string) => void
  run: () => void
}

const examples = [{ id: 'A01', th: 'A01 · M/M/1', en: 'A01 · M/M/1', input: exampleQuick() }, ...presets]

function Controls({ input: x, onChange, run, en, busy, onSimulation, result, editOnOpen }: QuickProps) {
  const t = translate(en)
  const [asRate, setRate] = useState(x.enteredRate !== undefined)
  const [choosing, showGuide] = useState(false)
  const [expanded, setExpanded] = useState(editOnOpen || x.lambda === 0)
  const names = modelLabels(t)
  const multi = x.model.includes('/c')
  const loss = x.model.endsWith('/K')
  const set = (patch: Partial<QuickInput>) => {
    const origin =
      x.origin.startsWith('Legacy ·') || x.origin === 'A01 · Synthetic' ? 'Edited · ' + x.origin : x.origin
    onChange({ ...x, origin, ...patch })
  }
  const veh = x.unit === 'veh'
  const units = veh ? t('คัน', 'veh') : t('คน', 'person')
  const hourly = units + t('/ชม.', '/h')
  const seconds = t('วินาที/', 's/') + units
  const num = (key: 'lambda' | 'c' | 'service' | 'sd' | 'K', title: string, unit: string) => {
    const reciprocal = key === 'service' && asRate
    const value = reciprocal && x.service > 0 ? serviceRate(x) : x[key]
    return (
      <Field
        name={title}
        unit={unit}
        min={0}
        type="number"
        value={value === -1 || !Number.isFinite(value) ? '' : value}
        error={errors.includes(key) ? errorLabel[key] : undefined}
        set={(v) => {
          const n = v === '' || !Number.isFinite(+v) ? -1 : +v
          if (key !== 'service') set({ [key]: n })
          else set(serviceInput(n, reciprocal))
        }}
      />
    )
  }
  const validation = quickSchema.safeParse(x)
  const errors = validation.success ? [] : validation.error.issues.map((i) => String(i.path[0]))
  const errorLabel: Record<string, string> = {
    lambda: t(
      'ใส่ยอดรวมต่อชั่วโมงตั้งแต่ 0 ถึง 1,000,000,000 เช่น 300',
      'Enter total arrivals per hour from 0 to 1,000,000,000, e.g. 300',
    ),
    service: asRate
      ? t(
          'ใส่อัตราต่อช่องตั้งแต่ 0.0036 ถึง 3,600,000 ' + hourly,
          'Enter a rate from 0.0036 to 3,600,000 ' + hourly + ' per server',
        )
      : t('เวลาบริการต้องอยู่ในช่วง 0.001 ถึง 1,000,000 วินาที', 'Service time must be 0.001 through 1,000,000 s'),
    c: t('จำนวนช่องต้องเป็นจำนวนเต็ม 1 ถึง 2,048', 'Enter 1 to 2,048 servers as a whole number'),
    K: x.independent
      ? t(
          'ใส่จำนวนที่รับได้ต่อแถวตั้งแต่ 1 ถึง 100,000 รวมผู้ที่กำลังรับบริการ',
          'Enter a whole number per line from 1 to 100,000 including the person or vehicle in service.',
        )
      : t(
          'ความจุรวมต้องนับช่องบริการด้วย ใส่จำนวนเต็มตั้งแต่ ' + (errors.includes('c') ? 1 : x.c) + ' ถึง 100,000',
          'Capacity includes all servers. Enter a whole number from ' +
            (errors.includes('c') ? 1 : x.c) +
            ' to 100,000.',
        ),
    sd: t('ส่วนเบี่ยงเบนมาตรฐานต้องอยู่ในช่วง 0 ถึง 10⁶ วินาที', 'Service SD must be 0 through 10⁶ s'),
    origin: t('แหล่งข้อมูลยาวเกิน 300 ตัวอักษร', 'Source exceeds 300 characters'),
  }
  return (
    <aside className="panel card q-settings" data-collapsed={!!result && !expanded}>
      <div className="spread q-settings-title">
        <h2>{t('ตั้งค่าแบบจำลอง', 'Model settings')}</h2>
        <SlidersHorizontal size={18} />
      </div>
      <div className="q-settings-actions">
        <button
          type="button"
          className="q-help"
          aria-haspopup="dialog"
          data-testid="quick-guide"
          onClick={() => showGuide(true)}
        >
          <CircleHelp />
          {t('ช่วยเลือกแบบจำลอง', 'Help me choose a model')}
          <ChevronRight />
        </button>
        {result && (
          <button
            type="button"
            className="outline q-toggle"
            data-testid="quick-toggle"
            aria-controls="quick-controls"
            aria-expanded={expanded}
            onClick={() => setExpanded(!expanded)}
          >
            <SlidersHorizontal size={16} />
            {expanded ? t('ซ่อนการตั้งค่า', 'Hide settings') : t('ตั้งค่าแบบจำลอง', 'Model settings')}
          </button>
        )}
      </div>
      <div
        className="controls quick-controls"
        id="quick-controls"
        onKeyDown={(e) => {
          if (
            e.key === 'Enter' &&
            !e.nativeEvent.isComposing &&
            e.target instanceof HTMLInputElement &&
            !busy &&
            validation.success
          ) {
            e.preventDefault()
            run()
          }
        }}
      >
        <Select
          name={t('แบบจำลอง', 'Model')}
          items={
            Object.fromEntries(models.map((m) => [m, names[m] + ' · ' + m])) as Record<
              QuickInput['model'],
              string
            >
          }
          value={x.model}
          set={(model) =>
            set({
              model,
              ...(!model.includes('/c') && { c: 1, independent: false }),
              ...(model !== 'M/G/1' && { sd: 0 }),
              ...(!model.endsWith('/K') && (x.K <= 0 || x.K > 100000 || !Number.isInteger(x.K)) && { K: 5 }),
            })
          }
        />
        <Select
          name={t('หน่วยที่วิเคราะห์', 'Modeled unit')}
          value={x.unit}
          items={{ veh: t('รถ', 'Vehicles'), person: t('คน', 'People') }}
          set={(unit) => set({ unit })}
        />
        {num('lambda', t('อัตรามาถึงรวม λ', 'Total arrivals λ'), hourly)}
        <div className="q-service-input">
          <div className="q-switch" role="group" aria-label={t('หน่วยบริการต่อช่อง', 'Service units per server')}>
            <button
              type="button"
              data-testid="quick-seconds"
              aria-pressed={!asRate}
              onClick={() => setRate(false)}
            >
              {seconds}
            </button>
            <button
              type="button"
              data-testid="quick-hourly"
              aria-pressed={asRate}
              onClick={() => setRate(true)}
            >
              {units + t('/ชั่วโมง', '/h')}
            </button>
          </div>
          {num(
            'service',
            asRate
              ? t(veh ? 'อัตราระบายต่อช่อง μ' : 'อัตราบริการต่อช่อง μ', 'Service rate per server μ')
              : t('เวลาบริการเฉลี่ย', 'Mean service time'),
            asRate ? hourly : seconds,
          )}
          {!errors.includes('service') && (
            <p className="q-hint" data-testid="quick-equivalent">
              {t('ต่อช่อง ≈ ', 'Per server ≈ ')}
              {asRate ? display(x.service) + ' ' + seconds : display(serviceRate(x)) + ' ' + hourly}
            </p>
          )}
        </div>
        {x.model === 'M/G/1' &&
          num('sd', t('ส่วนเบี่ยงเบนมาตรฐาน σ', 'Service standard deviation σ'), t('วินาที', 's'))}
        {multi && num('c', t('ช่องบริการ c', 'Servers c'), t('ช่อง', 'servers'))}
        {multi && (
          <Select
            name={t('การจัดแถว', 'Queue organization')}
            value={x.independent ? 'split' : 'shared'}
            items={{
              shared: t('แถวร่วม', 'Shared queue'),
              split: t('แยกแถว สุ่มเท่ากัน', 'Independent, equal random split'),
            }}
            set={(v) => set({ independent: v === 'split' })}
          />
        )}
        {loss &&
          num(
            'K',
            x.independent ? t('ความจุต่อแถว K', 'Capacity per queue K') : t('ความจุรวม K', 'System capacity K'),
            units,
          )}
        {loss && (
          <p className="q-hint">
            {t(
              'K รวมตำแหน่งบริการ เมื่อเต็มจะปฏิเสธผู้มาใหม่',
              'K includes service. Arrivals finding K occupied leave.',
            )}
          </p>
        )}
        <button
          type="button"
          className="primary full q-calculate"
          data-testid="quick-calculate"
          disabled={busy || !validation.success}
          onClick={run}
        >
          <Calculator />
          {busy ? t('กำลังคำนวณ…', 'Calculating…') : t('คำนวณผล', 'Calculate results')}
        </button>
        <Field
          name={t('ที่มาข้อมูลสมการ', 'Analytical input source')}
          value={x.origin}
          error={errors.includes('origin') ? errorLabel.origin : undefined}
          set={(origin) => set({ origin })}
        />
        <div className="q-examples">
          <label className="field">
            <span>
              <Database size={15} /> {t('ตัวอย่างทั่วไป', 'General examples')}
            </span>
            <select
              data-testid="quick-preset"
              value=""
              onChange={(e) => {
                const found = examples.find((p) => p.id === e.target.value)
                if (found) onChange({ ...found.input })
              }}
            >
              <option value="" disabled>
                {t('เลือกตัวอย่าง', 'Load example')}
              </option>
              {examples.map((p) => (
                <option key={p.id} value={p.id}>
                  {en ? p.en : p.th}
                </option>
              ))}
            </select>
          </label>
          <p className="q-hint">
            {t('ตัวอย่างเดิม 8 กรณีเป็นค่าที่ยังไม่ผ่านการยืนยัน', 'The eight legacy presets are unverified.')}
          </p>
        </div>
      </div>
      {choosing && (
        <GuideDialog
          t={t}
          input={x}
          busy={busy}
          apply={(patch) => {
            setExpanded(true)
            set(patch)
          }}
          close={() => showGuide(false)}
          onSimulation={validation.success ? onSimulation : undefined}
        />
      )}
    </aside>
  )
}

function Equation({ entry, t }: { entry: TraceStep; t: Translate }) {
  // Only expressions constructed by the local engine are typeset. Inputs remain plain text.
  const html = katex.renderToString(entry.expression, {
    trust: false,
    throwOnError: false,
    displayMode: true,
  })
  return (
    <div className="q-equation">
      <div className="q-math" dangerouslySetInnerHTML={{ __html: html }} />
      <div className="q-sub">
        {entry.substitution} ={' '}
        <strong>
          {entry.displayValue} {entry.unit}
        </strong>
      </div>
      {entry.noteTh && <p className="q-hint">{t(entry.noteTh, entry.noteEn)}</p>}
    </div>
  )
}

function Probability({
  result: r,
  t,
  inspect,
}: {
  result: QuickResult
  t: Translate
  inspect: QuickProps['inspect']
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [waiting, setWaiting] = useState(false)
  const symbol = waiting ? 'Q' : 'N'
  const id = waiting ? 'pq' : 'pn'
  const data = waiting ? r.pq : r.pn
  const tail = waiting ? r.qTail : r.tail
  const label = waiting ? t('เฉพาะผู้รอ', 'Waiting only') : t('รวมผู้รับบริการ', 'Including service')
  const vehicle = r.unit === 'veh'
  const title = t(
    vehicle ? (waiting ? 'ปกติมีรถรอกี่คัน' : 'ปกติมีรถกี่คันในระบบ') : waiting ? 'ปกติมีคนรอกี่คน' : 'ปกติมีกี่คนในระบบ',
    'Occupancy distribution',
  )
  const unit = vehicle ? t('คัน', 'veh') : t('คน', 'person')
  const p95 = r.quantiles.find((q) => q.p === 0.95)?.[symbol]
  const explanation =
    p95 === undefined
      ? label
      : t(
          'อย่างน้อย 95% ของเวลา มี' +
            (vehicle ? 'รถ' : 'คน') +
            (waiting ? 'รอ' : 'ในระบบ') +
            'ไม่เกิน ' +
            display(p95) +
            ' ' +
            unit,
          'At least 95% of the time there are at most ' +
            display(p95) +
            (vehicle ? ' vehicles' : ' people') +
            (waiting ? ' waiting.' : ' in the system.'),
        )
  const ordered = useMemo(() => [...data, ...(tail == null ? [] : [tail])], [data, tail])
  const labels = useMemo(() => [...data.map((_, i) => String(i)), '>' + (data.length - 1)], [data])
  useEffect(() => {
    if (!ref.current || !data.length) return
    const chart = init(ref.current, undefined, { renderer: 'svg' })
    const resize = new ResizeObserver(() => chart.resize())
    resize.observe(ref.current)
    const top = Math.min(1, Math.max(0.1, Math.ceil(Math.max(...ordered) * 10) / 10))
    chart.setOption({
      animation: false,
      grid: { left: 46, right: 15, top: 12, bottom: 29 },
      tooltip: { trigger: 'axis', renderMode: 'richText', valueFormatter: (v: number) => display(v, 6) },
      textStyle: { fontFamily: 'DM Sans Variable, Noto Sans Thai Variable, sans-serif', color: '#576A63' },
      xAxis: {
        type: 'category',
        data: labels,
        axisLine: { lineStyle: { color: '#DCDED4' } },
        axisLabel: { showMinLabel: true, showMaxLabel: true, color: '#576A63' },
      },
      yAxis: {
        type: 'value',
        min: 0,
        max: top,
        interval: top / 4,
        axisLabel: { formatter: (v: number) => Math.round(v * 1000) / 10 + '%' },
        splitLine: { lineStyle: { color: '#E6E7DD' } },
      },
      series: [
        {
          name: 'P(' + symbol + ')',
          type: 'bar',
          barMaxWidth: 54,
          data: ordered.map((value, i) => ({
            value,
            itemStyle: {
              color: i === ordered.length - 1 ? '#B79355' : '#277762',
              borderRadius: [3, 3, 0, 0],
            },
          })),
        },
      ],
    })
    chart.on('click', (event) => {
      const index = event.dataIndex
      inspect(index >= 0 && index < data.length ? id + '.' + index : id)
    })
    return () => {
      resize.disconnect()
      chart.dispose()
    }
  }, [data, ordered, labels, symbol, inspect, id])
  if (!data.length)
    return (
      <section className="panel card q-distribution">
        <h2>{title}</h2>
        <p>
          {t(
            'ค่าเฉลี่ยและความผันแปรที่กรอกใช้คำนวณจำนวนรอเฉลี่ยได้ หากต้องการทราบโอกาสที่แถวจะยาวถึงแต่ละระดับ ให้กำหนดรูปแบบเวลาบริการในหน้าจำลอง',
            'Mean and standard deviation alone do not determine M/G/1 state probabilities. Specify a service distribution in simulation to estimate percentiles.',
          )}
        </p>
      </section>
    )
  return (
    <section className="panel card q-distribution">
      <div className="spread q-wrap">
        <h2>{title}</h2>
        <div className="q-switch">
          <button aria-pressed={!waiting} onClick={() => setWaiting(false)}>
            N · {t('ในระบบ', 'In system')}
          </button>
          <button aria-pressed={waiting} onClick={() => setWaiting(true)}>
            Q · {t('รอ', 'Waiting')}
          </button>
        </div>
      </div>
      <div className="spread q-wrap q-hint">
        <span>{explanation}</span>
        <button className="q-link" onClick={() => inspect(id)}>
          P({symbol} &gt; {data.length - 1}) = {display(tail, 6)} <ChevronRight size={14} />
        </button>
      </div>
      <div className="q-chart" role="img" aria-label={title + ' · ' + label} ref={ref} />
      <div className="q-percentiles">
        {r.quantiles.map((q) => (
          <button key={q.p} onClick={() => inspect(symbol + Math.round(100 * q.p))}>
            <span>P{Math.round(q.p * 100)}</span> <b>{display(q[symbol])}</b> {unit}
          </button>
        ))}
      </div>
      {r.quantiles.length !== 4 && (
        <Warning>
          {t('บางเปอร์เซ็นไทล์เกินขอบเขตการหาค่าเชิงตัวเลข', 'Some quantiles exceed the numerical range.')}
        </Warning>
      )}
      <details>
        <summary>{t('ดูค่าความน่าจะเป็นรายสถานะ', 'State probability table')}</summary>
        <Table
          head={[symbol + ' (' + unit + ')', t('ความน่าจะเป็น', 'Probability')]}
          rows={ordered.map((v, i) => [
            <button className="q-link" onClick={() => inspect(i < data.length ? id + '.' + i : id)}>
              {symbol} {i < data.length ? '= ' : ''}
              {labels[i]}
            </button>,
            String(v),
          ])}
        />
      </details>
    </section>
  )
}

function Sensitivity({
  input,
  t,
  onChange,
}: {
  input: QuickInput
  t: Translate
  onChange: QuickProps['onChange']
}) {
  const [metric, setMetric] = useState<keyof SensitivityPoint['values']>('Wq')
  const deferred = input.model.endsWith('/K') && input.K > 2048
  const [computed, setComputed] = useState<SensitivityPoint[][]>()
  const [failed, setFailed] = useState(false)
  const [attempt, retry] = useState(0)
  const rows = useMemo(() => (deferred ? computed : sensitivity(input)), [input, computed, deferred])
  useEffect(() => {
    if (!deferred) return
    return startWorker<SensitivityPoint[][]>(
      () => new Worker(new URL('./sensitivity.worker.ts', import.meta.url), { type: 'module' }),
      input,
      (points, worker) => {
        setComputed(points)
        worker.terminate()
      },
      () => setFailed(true),
    )
  }, [deferred, input, attempt])
  const [selected, select] = useState<SensitivityPoint>()
  const selection = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (selected) selection.current?.scrollIntoView({ block: 'nearest' })
  }, [selected])
  const point = useMemo(() => (selected ? analyze(selected.input, 'sensitivity-preview') : null), [selected])
  const entry = point?.trace.find((s) => s.metricId === (point.stable ? metric : 'Wq'))
  if (failed)
    return (
      <Warning>
        {t('คำนวณตารางความไวไม่สำเร็จ', 'Sensitivity calculation failed.')}
        <button
          className="outline"
          onClick={() => {
            setFailed(false)
            retry(attempt + 1)
          }}
        >
          {t('ลองอีกครั้ง', 'Try again')}
        </button>
      </Warning>
    )
  if (!rows)
    return (
      <section className="panel card" role="status">
        {t('กำลังคำนวณความไว…', 'Calculating sensitivity…')}
      </section>
    )
  const values = rows.flat().map((r) => r.values[metric] ?? 0)
  const max = Math.max(...values)
  return (
    <section className="panel card q-sensitivity">
      <div className="spread q-wrap">
        <h2>
          {t(
            rows.length > 1 ? 'ถ้าเปลี่ยนจำนวนที่มาถึงหรือจำนวนช่อง' : 'ถ้าเปลี่ยนจำนวนที่มาถึง',
            rows.length > 1 ? 'Vary demand or server count' : 'Vary demand',
          )}
        </h2>
        <select
          aria-label={t('ตัวชี้วัดความไว', 'Sensitivity metric')}
          value={metric}
          onChange={(e) => setMetric(e.target.value as typeof metric)}
        >
          <option value="Wq">{t('เวลารอ', 'Wait')} Wq (s)</option>
          <option value="W">{t('เวลาในระบบ', 'Time in system')} W (s)</option>
          <option value="Lq">
            {t('จำนวนรอ', 'Queue count')} Lq ({input.unit})
          </option>
          <option value="L">
            {t('ในระบบ', 'In system')} L ({input.unit})
          </option>
        </select>
      </div>
      <p className="q-hint">
        {t(
          'แถวคือจำนวนช่องบริการ คอลัมน์คือยอดที่มาถึงต่อชั่วโมง เลือกช่องตารางเพื่อดูวิธีคิด',
          'Rows show server counts. Columns show arrivals per hour. Select a cell to see the calculation.',
        )}
        {' · '}
        {t('ไม่เสถียร', 'Unstable')} = ∞ · {t('นอกเงื่อนไข', 'Outside model')} = —
      </p>
      {input.independent && (
        <p className="q-hint">
          {t(
            'λ คืออัตรารวม ผลแต่ละช่องตารางเป็นค่าต่อแถวเมื่อแบ่งรถแบบสุ่มเท่า ๆ กัน',
            'λ is total demand. Each cell describes a single queue after uniform random splitting.',
          )}
        </p>
      )}
      <div className="table-wrap" tabIndex={0}>
        <table>
          <thead>
            <tr>
              <th scope="col">
                {t('ช่อง / ยอดเข้า', 'Servers / arrivals')} ({input.unit}/h)
              </th>
              {rows[0].map((cell, i) => (
                <th key={i} scope="col">
                  {display(cell.input.lambda)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row[0].input.c}>
                <th scope="row">{row[0].input.c}</th>
                {row.map((cell, i) => {
                  const value = cell.values[metric]
                  const label = value == null ? '—' : displayEstimate(value, t)
                  const base = cell.input.c === input.c && cell.input.lambda === input.lambda
                  const weight = max && value ? Math.sqrt(value / max) : 0
                  return (
                    <td key={i}>
                      <button
                        disabled={cell.state === 'invalid'}
                        onClick={() => select(cell)}
                        data-base={base}
                        aria-pressed={selected === cell}
                        aria-label={
                          'c=' +
                          cell.input.c +
                          ', λ=' +
                          cell.input.lambda +
                          ', ' +
                          metric +
                          ' ' +
                          (cell.state === 'unstable' ? t('ไม่เสถียร', 'unstable') : label)
                        }
                        style={{
                          backgroundColor:
                            cell.state === 'unstable'
                              ? '#F9EAE1'
                              : 'rgba(22,101,80,' + (0.025 + 0.26 * weight) + ')',
                        }}
                      >
                        {cell.state === 'unstable' ? '∞' : label}
                      </button>
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {selected && entry && (
        <div aria-live="polite" className="q-point">
          <div className="spread q-wrap" ref={selection}>
            <b>
              {selected.input.model} · c={selected.input.c} · λ={display(selected.input.lambda)} {input.unit}
              /h
            </b>
            <button
              className="q-link"
              onClick={() => {
                onChange({ ...selected.input, origin: 'Sensitivity · ' + input.origin.slice(0, 270) })
                requestAnimationFrame(() =>
                  document.getElementById('quick-controls')?.scrollIntoView({ block: 'start' }),
                )
              }}
            >
              {t('ใช้ค่าชุดนี้', 'Use these inputs')}
              <ChevronRight size={15} />
            </button>
          </div>
          <Equation entry={entry} t={t} />
        </div>
      )}
    </section>
  )
}

function Reading({ input, result: r, t }: { input: QuickInput; result: QuickResult; t: Translate }) {
  const hourly = input.unit === 'veh' ? t('คัน/ชม.', 'veh/h') : t('คน/ชม.', 'people/h')
  const perUnit = input.unit === 'veh' ? t('วินาที/คัน', 's/vehicle') : t('วินาที/คน', 's/person')
  const service =
    input.model === 'M/D/1' || (input.model === 'M/G/1' && input.sd === 0)
      ? t('ใช้เวลาเท่ากันทุกครั้ง', 'Fixed service')
      : t('ใช้เวลาต่างกัน เฉลี่ย', 'Variable service averaging')
  const empty = r.lambda === 0
  const finite = r.Pblock !== null
  const title = empty
    ? t('ยังไม่มียอดที่มาถึงในข้อมูลชุดนี้', 'No arrivals in this dataset')
    : !r.stable
      ? t('ยอดที่มาถึงเท่ากับหรือเกินกำลังบริการ', 'Unstable system · Demand meets or exceeds capacity')
      : finite
        ? t('เมื่อเต็มจะไม่รับผู้มาใหม่', 'New arrivals leave when full')
        : t(
            'รอก่อนรับบริการเฉลี่ย ' + displayEstimate(r.Wq, t) + ' วินาที',
            'Average wait before service is ' + displayEstimate(r.Wq, t).toLowerCase() + ' seconds',
          )
  return (
    <>
      <p className="q-scope">
        {t('ผลระยะยาว · ใช้ข้อมูลแยกจากการจำลอง', 'Long-run theory · Separate inputs from simulation')}
        {input.independent && t(' · ผลต่อหนึ่งแถว', ' · Results per line')}
      </p>
      <h2 className="q-reading" data-testid="quick-reading">
        {title}
      </h2>
      <p className="q-explanation">
        {t('มาถึงเฉลี่ย ', 'Average arrivals ')}
        <b>
          {display(r.lambda)} {hourly}
        </b>
        {t(' จากกำลังบริการ ', ' against a capacity of ')}
        <b>
          {display(r.capacity)} {hourly}
        </b>
        {r.utilization !== null && (
          <>
            {' '}
            · {t('ใช้งานเฉลี่ย ', 'Average utilization ')}
            <b>{display(r.utilization * 100, 1)}%</b>
          </>
        )}
      </p>
      {empty ? (
        <p className="q-message">
          {t(
            'กรอกยอดที่มาถึงต่อชั่วโมงเพื่อประเมินเวลารอ ค่าเมื่อไม่มีผู้มาถึงเป็นเพียงกรณีสมมติ',
            'Enter arrivals per hour to estimate waits. Values at zero demand are hypothetical.',
          )}
        </p>
      ) : !r.stable ? (
        <p className="q-message">
          {t(
            'หาเวลารอเฉลี่ยระยะยาวไม่ได้ ลองเพิ่มช่อง ลดเวลาบริการ หรือจำลองเฉพาะช่วงที่ต้องการ',
            'There is no finite long-run mean wait. Try more servers, faster service or a finite simulation window.',
          )}
        </p>
      ) : (
        finite && (
          <p className="q-message">
            {t('โอกาสถูกปฏิเสธเมื่อมาถึง ', 'Chance of rejection on arrival ')}
            {display(r.Pblock! * 100)}% ·{' '}
            {t('เวลารอเฉลี่ยคิดเฉพาะผู้ที่รับเข้า', 'Waits include admitted arrivals only.')}
          </p>
        )
      )}
      <p className="q-hint">
        {r.model} · {t('มาถึงแบบสุ่ม', 'Random arrivals')} · {input.c}{' '}
        {t('ช่อง', input.c === 1 ? 'server' : 'servers')} · {service} {display(input.service)} {perUnit}
      </p>
    </>
  )
}

function Results({ input, result: r, inspect, en, onChange }: QuickProps & { result: QuickResult }) {
  const t = translate(en)
  const [showZero, setShowZero] = useState(false)
  if (r.lambda === 0 && !showZero)
    return (
      <section className="panel card q-overview">
        <Reading input={input} result={r} t={t} />
        <button type="button" className="outline full" onClick={() => setShowZero(true)}>
          {t('ดูผลสมมติกรณีไม่มีผู้มาถึง', 'Show hypothetical zero-demand results')}
          <ChevronRight />
        </button>
      </section>
    )
  const byId = (id: string) => r.trace.find((s) => s.metricId === id)!
  const highlights = [
    ['Wq', Timer, t('เวลารอเฉลี่ย', 'Mean wait')],
    ['W', Clock3, t('รวมเวลาบริการ', 'Wait + service')],
    ['Lq', ListOrdered, t('จำนวนรอเฉลี่ย', 'Mean waiting')],
    ['L', BarChart3, t('จำนวนรวมเฉลี่ย', 'Mean in system')],
  ] as const
  const unit = (s: string) =>
    en
      ? s
      : ((
          { s: 'วินาที', veh: 'คัน', person: 'คน', 'veh/h': 'คัน/ชม.', 'person/h': 'คน/ชม.' } as Record<
            string,
            string
          >
        )[s] ?? s)
  return (
    <>
      <section className="panel card q-overview">
        <Reading input={input} result={r} t={t} />
        {r.warnings.includes('NEAR_CAPACITY') && (
          <Warning>
            {t(
              'ρ ต่ำกว่า 1 เล็กน้อย การปัดอาจแสดงเป็น 1 ผลลัพธ์ไวต่อการเปลี่ยนแปลงของอัตรามาก',
              'ρ is slightly below 1 and may round to 1. Means are highly sensitive to small rate changes.',
            )}{' '}
            · ρ = {r.rho}
          </Warning>
        )}
        {r.warnings.includes('PROBABILITY_UNDERFLOW') && (
          <Warning>
            {t(
              'บางความน่าจะเป็นเล็กเกินช่วงตัวเลข ค่าศูนย์อาจเกิดจากข้อจำกัดความละเอียด',
              'Some probabilities are below the numerical range. Zero can indicate underflow.',
            )}
          </Warning>
        )}
        {r.stable && (
          <div className="q-highlights">
            {highlights.map(([id, Icon, label]) => (
              <button key={id} data-testid={'quick-' + id} onClick={() => inspect(id)}>
                <span>
                  <Icon size={17} />
                  {label}
                </span>
                <strong>{displayEstimate(byId(id).rawValue, t)}</strong> <small>{unit(byId(id).unit)}</small>
              </button>
            ))}
          </div>
        )}
        <details>
          <summary>
            {t('เงื่อนไขของแบบจำลอง', 'Model assumptions')} · {r.model}
          </summary>
          <p>
            {t(
              'ผลเป็นค่าเฉลี่ยระยะยาว หากต้องการดูระยะที่แถวล้นในช่วงเวลาหนึ่ง ให้ใช้การจำลอง',
              'These estimates describe the long run. Use simulation for physical spillback over a specific period.',
            )}
          </p>
          <p>{t(r.assumptionTh, r.assumptionEn)}</p>
          <p className="q-source">
            {t('ที่มาข้อมูลสมการ', 'Analytical source')} · {input.origin || t('ยังไม่ระบุ', 'Unspecified')}
          </p>
        </details>
        <details>
          <summary>{t('อัตรา โอกาสต้องรอ และวิธีคำนวณ', 'Rates, waiting probability and formulas')}</summary>
          <p className="q-hint">
            {t(
              'Wq คือเวลารอ ส่วน W รวมเวลาบริการด้วย จำนวนเฉลี่ย Lq นับเฉพาะที่รอ ส่วน L รวมที่กำลังรับบริการด้วย',
              'Wq is the average wait. W includes service time. Lq counts those waiting on average. L also counts those being served.',
            )}
          </p>
          <button className="q-link" onClick={() => inspect('rho')}>
            <Gauge size={18} /> {t('ความต้องการเทียบกับกำลังบริการ', 'Demand relative to capacity')} · ρ ={' '}
            {byId('rho').displayValue}
            <ChevronRight size={15} />
          </button>
          <div className="q-rates">
            {['lambda', 'mu', 'capacity', 'throughput', 'P0', 'Pwait', 'Pblock', 'utilization'].map((id) => {
              const step = byId(id)
              return (
                step && (
                  <button key={id} onClick={() => inspect(id)}>
                    <span>
                      {t(step.th, step.en)}{' '}
                      {id === 'lambda' ? 'λ' : id === 'mu' ? 'μ' : id === 'P0' ? 'P₀' : ''}
                    </span>
                    <b>
                      {step.displayValue} {step.unit.endsWith('/h') ? unit(step.unit) : ''}
                    </b>
                  </button>
                )
              )
            })}
          </div>
          <div className="q-method">
            <div className="spread q-wrap">
              <b>{t('เวลารอเฉลี่ย', 'Mean wait')} · Wq</b>
              <button className="q-link" onClick={() => inspect('Wq')}>
                {t('วิธีคำนวณ', 'Calculation details')}
                <ChevronRight size={15} />
              </button>
            </div>
            <Equation entry={byId('Wq')} t={t} />
          </div>
        </details>
      </section>
      {r.stable && <Probability result={r} inspect={inspect} t={t} />}
      <Sensitivity key={r.trace[0].runId} input={input} t={t} onChange={onChange} />
    </>
  )
}

export function Quick(props: QuickProps) {
  const t = translate(props.en)
  const resultPane = useRef<HTMLDivElement>(null)
  const showResult = useRef(false)
  useEffect(() => {
    if (props.busy || !showResult.current || !props.result) return
    showResult.current = false
    resultPane.current?.focus({ preventScroll: true })
    resultPane.current?.scrollIntoView({ block: 'start' })
  }, [props.busy, props.result])
  return (
    <>
      <Controls
        {...props}
        run={() => {
          showResult.current = true
          props.run()
        }}
      />
      <div className="stack quick-results" data-testid="quick-results" tabIndex={-1} ref={resultPane}>
        {props.result ? (
          <Results {...props} result={props.result} />
        ) : (
          <section className="panel card q-empty">
            <BarChart3 size={28} />
            <h2>
              {props.busy
                ? t('กำลังคำนวณ…', 'Calculating…')
                : t('ประเมินเวลารอเฉลี่ยระยะยาว', 'Estimate the long-run average wait')}
            </h2>
            <p>
              {t(
                'หน้านี้ใช้ข้อมูลแยกจากการจำลอง กรอกจำนวนที่มาถึงรวมต่อชั่วโมง แล้วระบุเวลาต่อรายหรือจำนวนที่ให้บริการได้ต่อชั่วโมงต่อช่อง หากไม่แน่ใจ ให้กด “ช่วยเลือกแบบจำลอง”',
                'Theory uses separate inputs from simulation. Enter total arrivals per hour and either seconds per unit or hourly capacity per server. “Help me choose a model” can guide you.',
              )}
            </p>
          </section>
        )}
      </div>
    </>
  )
}
