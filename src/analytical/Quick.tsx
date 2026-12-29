import { useEffect, useMemo, useRef, useState } from 'react'
import {
  BarChart3,
  ChevronRight,
  Clock3,
  Database,
  Gauge,
  ListOrdered,
  SlidersHorizontal,
  Timer,
} from 'lucide-react'
import { init, use } from 'echarts/core'
import { BarChart } from 'echarts/charts'
import { GridComponent, TooltipComponent } from 'echarts/components'
import { SVGRenderer } from 'echarts/renderers'
import katex from 'katex'
import { Field, Select, Table, Warning, translate, type Translate } from '../ui'
import { display, type TraceStep } from '../trace'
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

use([BarChart, GridComponent, TooltipComponent, SVGRenderer])

interface QuickProps {
  input: QuickInput
  onChange: (input: QuickInput) => void
  result?: QuickResult
  en: boolean
  inspect: (id: string) => void
  run: () => void
}

const examples = [{ id: 'A01', th: 'A01 · M/M/1', en: 'A01 · M/M/1', input: exampleQuick() }, ...presets]

function Controls({ input: x, onChange, run, en }: QuickProps) {
  const t = translate(en)
  const [asRate, setRate] = useState(false)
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
  const num = (key: 'lambda' | 'c' | 'service' | 'sd' | 'K', title: string, unit: string) => {
    const reciprocal = key === 'service' && asRate
    const value = reciprocal && x.service > 0 ? (x.enteredRate ?? 3600 / x.service) : x[key]
    return (
      <Field
        name={title}
        unit={unit}
        min={0}
        type="number"
        value={value === -1 || !Number.isFinite(value) ? '' : value}
        set={(v) => {
          const n = v === '' || !Number.isFinite(+v) ? -1 : +v
          if (key !== 'service') set({ [key]: n })
          else if (reciprocal && n > 0 && Number.isFinite(3600 / n))
            set({ service: 3600 / n, enteredRate: n })
          else set({ service: n, enteredRate: undefined })
        }}
      />
    )
  }
  const validation = quickSchema.safeParse(x)
  const errors = validation.success ? [] : validation.error.issues.map((i) => String(i.path[0]))
  const errorLabel: Record<string, string> = {
    lambda: t('λ ต้องเป็น 0 หรือ 10⁻⁹ ถึง 10⁹', 'λ must be zero or 10⁻⁹ through 10⁹'),
    service: t('เวลาบริการต้องอยู่ในช่วง 0.001 ถึง 10⁶ วินาที', 'Service time must be 0.001 through 10⁶ s'),
    c: t('c ต้องเป็นจำนวนเต็ม 1 ถึง 2,048', 'c must be an integer from 1 to 2,048'),
    K: t(
      'K ต้องเป็นจำนวนเต็มอย่างน้อยเท่ากับจำนวนช่องในแถว และไม่เกิน 100,000',
      'K must be an integer between servers per queue and 100,000',
    ),
    sd: t('ส่วนเบี่ยงเบนมาตรฐานต้องอยู่ในช่วง 0 ถึง 10⁶ วินาที', 'Service SD must be 0 through 10⁶ s'),
    origin: t('แหล่งข้อมูลยาวเกิน 300 ตัวอักษร', 'Source exceeds 300 characters'),
  }
  return (
    <aside
      className="panel controls quick-controls"
      id="quick-controls"
      onKeyDown={(e) => {
        if (
          e.key === 'Enter' &&
          !e.nativeEvent.isComposing &&
          e.target instanceof HTMLInputElement &&
          validation.success
        ) {
          e.preventDefault()
          run()
        }
      }}
    >
      <div className="spread">
        <h2>{t('ตั้งค่าแบบจำลอง', 'Model settings')}</h2>
        <SlidersHorizontal size={18} />
      </div>
      <Select
        name={t('แบบจำลอง', 'Model')}
        items={Object.fromEntries(models.map((m) => [m, m])) as Record<QuickInput['model'], string>}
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
      <div>
        {num(
          'service',
          asRate
            ? t('อัตราบริการต่อช่อง μ', 'Service rate per server μ')
            : t('เวลาบริการเฉลี่ย', 'Mean service time'),
          asRate ? hourly : t('วินาที/', 's/') + units,
        )}
        <button className="q-unit" onClick={() => setRate(!asRate)}>
          {asRate
            ? t('กรอกเป็นเวลาต่อหน่วย', 'Enter time per unit')
            : t('กรอกเป็นอัตราต่อชั่วโมง', 'Enter hourly rate')}
        </button>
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
      {errors.length > 0 && (
        <Warning>{[...new Set(errors)].map((k) => errorLabel[k] ?? k).join(' · ')}</Warning>
      )}
      <Field
        name={t('ที่มาข้อมูลสมการ', 'Analytical input source')}
        value={x.origin}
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
  const title = t('การกระจายจำนวนในระบบ', 'Occupancy distribution')
  const unit = r.unit === 'veh' ? t('คัน', 'veh') : t('คน', 'person')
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
            'ค่าเฉลี่ยและส่วนเบี่ยงเบนมาตรฐานเพียงสองค่าไม่พอที่จะหา Pₙ ของ M/G/1 หากต้องการเปอร์เซ็นไทล์ให้เลือกการแจกแจงบริการในการจำลอง',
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
        <span>
          {symbol} ({unit}) · {label}
        </span>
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
  const rows = useMemo(() => (deferred ? computed : sensitivity(input)), [input, computed, deferred])
  useEffect(() => {
    if (!deferred) return
    const worker = new Worker(new URL('./sensitivity.worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = (e) => {
      setComputed(e.data)
      worker.terminate()
    }
    worker.onerror = () => {
      setFailed(true)
      worker.terminate()
    }
    worker.postMessage(input)
    return () => worker.terminate()
  }, [deferred, input])
  const [selected, select] = useState<SensitivityPoint>()
  const point = useMemo(() => (selected ? analyze(selected.input, 'sensitivity-preview') : null), [selected])
  const entry = point?.trace.find((s) => s.metricId === (point.stable ? metric : 'Wq'))
  if (failed)
    return (
      <Warning>
        {t('คำนวณตารางความไวไม่สำเร็จ โปรดลองอีกครั้ง', 'Sensitivity calculation failed. Run again.')}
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
        <h2>{t('ความไวต่อปริมาณเข้าและช่องบริการ', 'Demand and server sensitivity')}</h2>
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
          'เลือกช่องตารางเพื่อตรวจสมการ สีเข้มแสดงค่าสูงขึ้น',
          'Select a cell to inspect the equation. Darker cells show larger values.',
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
              <th scope="col">c / λ ({input.unit}/h)</th>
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
                          (cell.state === 'unstable' ? t('ไม่เสถียร', 'unstable') : display(value))
                        }
                        style={{
                          backgroundColor:
                            cell.state === 'unstable'
                              ? '#F9EAE1'
                              : 'rgba(22,101,80,' + (0.025 + 0.26 * weight) + ')',
                        }}
                      >
                        {cell.state === 'unstable' ? '∞' : value == null ? '—' : display(value)}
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
          <div className="spread q-wrap">
            <b>
              {selected.input.model} · c={selected.input.c} · λ={display(selected.input.lambda)} {input.unit}
              /h
            </b>
            <button
              className="q-link"
              onClick={() =>
                onChange({ ...selected.input, origin: 'Sensitivity · ' + input.origin.slice(0, 270) })
              }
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

function Results({ input, result: r, inspect, en, onChange }: QuickProps & { result: QuickResult }) {
  const t = translate(en)
  const byId = (id: string) => r.trace.find((s) => s.metricId === id)!
  const highlights = [
    ['Wq', Timer, t('เวลารอเฉลี่ย', 'Mean wait')],
    ['Lq', ListOrdered, t('จำนวนรอเฉลี่ย', 'Mean waiting')],
    ['W', Clock3, t('เวลาในระบบ', 'Time in system')],
    ['L', BarChart3, t('จำนวนในระบบ', 'Mean in system')],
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
        <div className="spread q-wrap">
          <h2>
            {r.model} ·{' '}
            {r.stable ? t('ผลสภาวะคงตัว', 'Steady-state analysis') : t('ระบบไม่เสถียร', 'Unstable system')}
          </h2>
          <button className="q-link" onClick={() => inspect('rho')}>
            <Gauge size={18} /> ρ = {byId('rho').displayValue}
            <ChevronRight size={15} />
          </button>
        </div>
        <p className={r.stable ? 'q-description' : 'notice warn'}>{t(r.assumptionTh, r.assumptionEn)}</p>
        <p className="q-source">
          {t('ที่มาข้อมูลสมการ', 'Analytical source')} · {input.origin || t('ยังไม่ระบุ', 'Unspecified')}
          {' / '}
          {t('ใช้ข้อมูลแยกจากการจำลองตามเวลา', 'Inputs are independent of the simulation profile')}
        </p>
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
                <strong>{byId(id).displayValue}</strong> <small>{unit(byId(id).unit)}</small>
              </button>
            ))}
          </div>
        )}
        <div className="q-rates">
          {['lambda', 'mu', 'capacity', 'throughput', 'P0', 'Pwait', 'Pblock', 'utilization'].map((id) => {
            const step = byId(id)
            return (
              step && (
                <button key={id} onClick={() => inspect(id)}>
                  <span>{t(step.th, step.en)}</span>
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
      </section>
      {r.stable && <Probability result={r} inspect={inspect} t={t} />}
      <Sensitivity key={r.trace[0].runId} input={input} t={t} onChange={onChange} />
    </>
  )
}

export function Quick(props: QuickProps) {
  const t = translate(props.en)
  const [expanded, setExpanded] = useState(false)
  return (
    <>
      {props.result && (
        <button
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
      <Controls {...props} />
      <div className="stack quick-results" data-testid="quick-results">
        {props.result ? (
          <Results {...props} result={props.result} />
        ) : (
          <section className="panel card q-empty">
            <BarChart3 size={28} />
            <h2>{t('วิเคราะห์สภาวะคงตัว', 'Steady-state analysis')}</h2>
            <p>
              {t(
                'กำหนดแบบจำลอง อัตรามาถึง และเวลาบริการ แล้วกดคำนวณเพื่อดูผล กราฟ และความไวต่อปริมาณรถ',
                'Choose a model, arrival rate and service time. Run to view means, probabilities and sensitivity.',
              )}
            </p>
          </section>
        )}
      </div>
    </>
  )
}
