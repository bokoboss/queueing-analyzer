import { useEffect, useEffectEvent, useState, useRef } from 'react'
import { ArrowRight, ChevronsRight, Undo2, Plus } from 'lucide-react'
import { translate } from './ui'
import type { Scenario, Run } from './domain'
import type { Draft } from './guided/model'
import { difference, span } from './guided/model'
import { guidedScenario } from './guidedScenario'
import { trialName } from './guided/alternatives'
import { ServiceInput } from './ServiceInput'
import { validService, type ServiceUnit } from './serviceRate'
import { display } from './trace'
import { startJob } from './workerClient'
import './experiments.css'

type Choice = { scenario: Scenario; run: Run }
type Test = { seconds: number; unit: ServiceUnit; alternate?: boolean }
type Batch = { id: string; tests: Choice[]; selected?: Choice; error?: string }

function variant(
  s: Scenario,
  seconds: number,
  unit: ServiceUnit,
  en: boolean,
  draft?: Draft,
  alternate = false,
) {
  const other = s.guide?.mode === 'group' ? 'even' : 'group'
  const next = alternate && draft ? guidedScenario(draft, en, s, other) : s
  const guide = next.guide && { ...next.guide, unit }
  return {
    ...next,
    id: crypto.randomUUID(),
    parentId: s.id,
    name: trialName(seconds, unit, en, guide),
    sourceType: next.sourceType === 'synthetic' ? ('synthetic' as const) : ('assumption' as const),
    guide,
    des: { ...next.des, service: { ...next.des.service, mean: seconds } },
  }
}

// Trial runs have their own worker. An experiment never changes the user's saved baseline.
export function useExperiments(
  s: Scenario | undefined,
  run: Run | undefined,
  draft: Draft | undefined,
  en: boolean,
) {
  const [batch, set] = useState<Batch>()
  const id = run?.runId
  const [job, request] = useState<{ id: string; test: Test }>()
  const [attempt, retry] = useState(0)
  const active = batch && batch.id === id ? batch : undefined
  const test = job?.id === id ? job?.test : undefined
  const d = s?.des
  const available = !!(
    d &&
    run?.des &&
    (run.des.metrics.arrivals || run.des.metrics.initial) &&
    !run.des.statistics.random &&
    d.replications === 1 &&
    d.service.kind === 'constant' &&
    !d.laneSpecs.length &&
    !d.classes.some((c) => c.service) &&
    !d.lossK &&
    !d.closures.length &&
    !d.initial.length &&
    d.geometry === 'pitch'
  )
  const dual = !!(draft && s?.guide?.unsure)
  const t = translate(en)
  // A language switch changes labels only. Keep the active run, selection and report intact.
  const settings = useEffectEvent(() => ({ draft, en }))
  useEffect(() => {
    if (!s || !id || !available || (!dual && !test)) {
      set(undefined)
      return
    }
    const { draft, en } = settings()
    const base = s.des.service.mean
    const tasks: Scenario[] = []
    if (dual) tasks.push(variant(s, base, draft!.serviceUnit, en, draft, true))
    if (test) {
      tasks.push(variant(s, test.seconds, test.unit, en))
      if (dual) tasks.push(variant(s, test.seconds, test.unit, en, draft, true))
    }
    set({ id, tests: [] })
    const tests: Choice[] = []
    const failed = () => set({ id, tests: [], error: 'failed' })
    return startJob(
      { type: 'run', scenario: tasks[0] },
      (data, worker) => {
        if (data.progress) return
        if (!data.run?.des) {
          worker.terminate()
          failed()
          return
        }
        tests.push({ scenario: tasks[tests.length], run: data.run })
        if (tests.length < tasks.length) {
          worker.postMessage({ type: 'run', scenario: tasks[tests.length] })
          return
        }
        worker.terminate()
        set({ id, tests, selected: test ? tests[dual ? (test.alternate ? 2 : 1) : 0] : undefined })
      },
      failed,
    )
  }, [id, s, available, dual, test, attempt])
  const selected = active?.selected
  const rows: Choice[] = s && run ? [{ scenario: s, run }, ...(active?.tests ?? [])] : []
  const busy =
    available && !!((!active && (dual || test)) || (active && !active.error && !active.tests.length))
  const select = (entry?: Choice) =>
    set((prev) => prev && { ...prev, selected: entry?.run.runId === id ? undefined : entry })
  const alternate = dual && !!selected && selected.scenario.guide?.mode !== s?.guide?.mode
  const panel =
    available && s && id ? (
      <Trial
        key={id}
        en={en}
        s={s}
        initial={test}
        busy={busy}
        submit={(next) => request({ id, test: { ...next, alternate } })}
      />
    ) : undefined
  const message = active?.error
    ? t(
        'เปรียบเทียบไม่ได้ ลองคำนวณใหม่ ค่าเดิมยังอยู่ครบ',
        'Comparison failed. Retry the run. The baseline is unchanged.',
      )
    : busy
      ? t('กำลังเปรียบเทียบ…', 'Comparing…')
      : ''
  const chart = message ? (
    <p role={active?.error ? 'alert' : 'status'}>
      {message}
      {active?.error && (
        <button className="outline" onClick={() => retry(attempt + 1)}>
          {t('ลองอีกครั้ง', 'Try again')}
        </button>
      )}
    </p>
  ) : rows.length > 1 ? (
    <Alternatives
      en={en}
      rows={rows}
      chosen={selected ?? rows[0]}
      select={select}
      dual={dual}
      unit={test?.unit ?? s?.guide?.unit ?? 'seconds'}
    />
  ) : null
  const enrich = (run: Run) => {
    if (selected) select({ ...selected, run })
  }
  return { selected, reset: () => select(), enrich, panel, chart, pending: busy && !!test }
}

function Trial({
  s,
  en,
  submit,
  busy,
  initial,
}: {
  s: Scenario
  en: boolean
  submit: (next: Test) => void
  busy: boolean
  initial?: Test
}) {
  const t = translate(en)
  const base = s.des.service.mean
  const [seconds, set] = useState(() =>
    String(initial?.seconds ?? (base > 3 ? 3 : base <= 0.001 ? 1 : Math.max(0.001, base / 2))),
  )
  const [unit, pick] = useState<ServiceUnit>(initial?.unit ?? s.guide?.unit ?? 'seconds')
  const [check, warn] = useState(false)
  const invalid = !validService(+seconds) || +seconds === base
  return (
    <form
      className="experiment"
      noValidate
      onSubmit={(e) => {
        e.preventDefault()
        warn(true)
        if (!busy && !invalid) submit({ seconds: +seconds, unit })
      }}
    >
      <div>
        <h2>
          <ChevronsRight />
          {t('ลองเปลี่ยนอัตราระบายรถ', 'Try a different service rate')}
        </h2>
        <p>
          {t('ค่าเดิม ', 'Baseline ')}
          {display(base)} {t('วินาที/คัน', 's/vehicle')} · {display(3600 / base)}{' '}
          {t('คัน/ชั่วโมงต่อช่อง', 'veh/h per lane')}
        </p>
      </div>
      <ServiceInput
        en={en}
        label={t('เวลาที่อยากลอง', 'Trial service time')}
        value={seconds}
        unit={unit}
        onUnitChange={pick}
        onChange={(v) => {
          set(v)
          warn(false)
        }}
        error={check && invalid ? t('ใส่ค่าที่ต่างจากค่าเดิม', 'Enter a different value') : undefined}
      />
      <button type="submit" data-testid="trial-run" className="primary" disabled={busy}>
        {t('เปรียบเทียบกับค่าเดิม', 'Compare with baseline')}
        <ArrowRight />
      </button>
    </form>
  )
}

export function TrialActions({
  en,
  reset,
  save,
  disabled,
  scenario,
}: {
  en: boolean
  reset: () => void
  save: () => void
  disabled: boolean
  scenario: Scenario
}) {
  const t = translate(en)
  const seconds = scenario.des.service.mean
  const bar = useRef<HTMLDivElement>(null)
  useEffect(() => {
    bar.current?.focus({ preventScroll: true })
    bar.current?.scrollIntoView({ block: 'nearest' })
  }, [scenario.id])
  return (
    <div className="trial-actions" ref={bar} tabIndex={-1}>
      <strong>
        {t('ผลทดลอง ', 'Preview ')}
        {display(seconds)} {t('วิ/คัน', 's/vehicle')} · {display(3600 / seconds)}{' '}
        {t('คัน/ชม./ช่อง · ยังไม่ได้เก็บในโครงการ', 'veh/h/lane · Not saved to project')}
      </strong>
      <button onClick={reset}>
        <Undo2 />
        {t('กลับไปค่าเดิม', 'Back to baseline')}
      </button>
      <button className="outline" disabled={disabled} onClick={save}>
        <Plus />
        {t('เก็บเป็นทางเลือก', 'Save as alternative')}
      </button>
    </div>
  )
}

function Alternatives({
  unit,
  rows,
  chosen,
  select,
  en,
  dual,
}: {
  rows: Choice[]
  chosen: Choice
  select: (c: Choice) => void
  en: boolean
  dual: boolean
  unit: ServiceUnit
}) {
  const t = translate(en)
  const m = chosen.run.des!.metrics
  const saved = rows[0].scenario
  const original = rows.find(
    (c) =>
      c.scenario.des.service.mean === saved.des.service.mean &&
      c.scenario.guide?.mode === chosen.scenario.guide?.mode,
  )!.run.des!.metrics
  const extent = Math.max(1, ...rows.map((c) => c.run.des!.metrics.peakM), m.storage)
  const delta = difference(original.peakM, m.peakM)
  const changed = chosen.scenario.des.service.mean !== saved.des.service.mean
  const time = (n: number) => (n === 0 ? t('0 นาที', '0 min') : span(n, en))
  return (
    <section className="panel alternatives" data-testid="trial-comparison">
      <h2>
        {dual
          ? t('ยอดรถเท่ากัน ถ้ามาคนละจังหวะล่ะ', 'Same count, different arrival patterns')
          : t('เทียบกับค่าเดิม', 'Compare service rates')}
      </h2>
      <p>
        {dual &&
          t(
            'ยังไม่ทราบจังหวะจริง จึงลองสองแบบ ผลจริงอาจต่างจากทั้งคู่ ',
            'These two assumptions may both differ from reality. ',
          )}
        {t('เลือกแถวเพื่อดูผัง · เส้นประคือระยะที่มี ', 'Select a row to view its queue · Dashed line marks ')}
        {display(m.storage)} {t('ม.', 'm')}
      </p>
      {rows.map((c) => {
        const data = c.run.des!.metrics
        const gap = difference(data.storage, data.peakM)
        const speed = c.scenario.des.service.mean
        const assumed = c.scenario.guide?.mode === 'group' ? t('เป็นกลุ่ม', 'Groups') : t('สม่ำเสมอ', 'Even')
        return (
          <button key={c.run.runId} aria-pressed={c.run.runId === chosen.run.runId} onClick={() => select(c)}>
            <span>
              {dual && assumed + ' · '}
              {unit === 'hourly'
                ? display(3600 / speed) + t(' คัน/ชม./ช่อง', ' veh/h/lane')
                : display(speed) + t(' วิ/คัน', ' s/vehicle')}
            </span>
            <span className="experiment-track" aria-hidden="true">
              <i style={{ width: (Math.min(data.peakM, data.storage) / extent) * 100 + '%' }} />
              <i style={{ width: (data.peakExcess / extent) * 100 + '%' }} />
              <i style={{ left: (data.storage / extent) * 100 + '%' }} />
            </span>
            <span>
              {display(data.peakM)} {t('ม.', 'm')} ·{' '}
              <b className={gap < 0 ? 'warn' : ''}>
                {gap === 0
                  ? t('เต็มพอดี', 'at limit')
                  : (gap < 0 ? t('เกิน ', 'over by ') : t('เหลือ ', 'spare ')) +
                    display(Math.abs(gap)) +
                    t(' ม.', ' m')}
              </b>
            </span>
          </button>
        )
      })}
      {changed && (
        <p className="experiment-delta" role="status">
          {delta === 0
            ? t('ระยะสูงสุดเท่าเดิม', 'Same peak length')
            : (delta > 0
                ? t('ระยะสูงสุดลดลง ', 'Peak reduced by ')
                : t('ระยะสูงสุดเพิ่มขึ้น ', 'Peak increased by ')) +
              display(Math.abs(delta)) +
              t(' เมตร', ' m')}{' '}
          · {t('เวลาที่เกินพื้นที่จาก ', 'Time over storage from ')}
          {time(original.exceed)}
          {t(' เป็น ', ' to ')}
          {time(m.exceed)}
        </p>
      )}
    </section>
  )
}
