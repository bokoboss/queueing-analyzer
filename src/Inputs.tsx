import { useState } from 'react'
import { FileInput, Plus, SlidersHorizontal, Trash2, ListChecks, Play } from 'lucide-react'
import { type DesInput, type Arrival, type Service } from './des/types'
import { desSchema } from './des/schema'
import { serviceMoments } from './des'
import { editSimulation } from './sampling'
import { type Scenario, scenarioSchema } from './domain'
import { translate, Field, Num, Select, Dialog, Warning, type Translate } from './ui'
import { display } from './trace'
import { ServiceSetting } from './ServiceInput'

export interface Settings {
  s: Scenario
  change: (s: Scenario) => void
  en: boolean
}
const serviceTypes = {
  constant: 'Constant',
  exponential: 'Exponential',
  uniform: 'Uniform',
  triangular: 'Triangular',
  lognormal: 'Lognormal',
  gamma: 'Gamma',
  empirical: 'Empirical',
  mixture: 'Mixture',
}
const arrivals = (t: Translate) => ({
  platoon: t('รถมาเป็นกลุ่ม', 'Platoons'),
  constant: t('ช่วงห่างคงที่', 'Constant spacing'),
  poisson: 'Poisson',
  fixed: t('สุ่มแบบตรึงยอด', 'Random, fixed count'),
  observed: t('เวลามาถึงรายคัน', 'Individual timestamps'),
  profile: t('ปริมาณรายช่วง', 'Demand profile'),
})
function list(s: string) {
  return s.trim()
    ? s
        .trim()
        .split(/[\s,]+/)
        .map(Number)
    : []
}
function Numbers({ name, value, set }: { name: string; value: number[]; set: (x: number[]) => void }) {
  return (
    <label className="field">
      <span>{name}</span>
      <textarea rows={3} defaultValue={value.join(', ')} onChange={(e) => set(list(e.target.value))} />
    </label>
  )
}
function Override({
  v,
  set,
  t,
  en,
}: {
  v: Service | undefined
  set: (s: Service | undefined) => void
  t: Translate
  en: boolean
}) {
  return (
    <div>
      <button
        className="outline"
        onClick={() =>
          set(
            v
              ? undefined
              : {
                  kind: 'constant',
                  mean: 8,
                  sd: 2,
                  min: 4,
                  max: 12,
                  mode: 8,
                  values: [4, 12, 60],
                  weights: [],
                  components: [],
                },
          )
        }
      >
        {v ? t('กลับไปใช้ค่าหลัก', 'Use inherited time') : t('กำหนดเวลาบริการเฉพาะ', 'Override service time')}
      </button>
      {v && (
        <div className="formgrid">
          <ServiceFields v={v} t={t} en={en} set={set} />
        </div>
      )}
    </div>
  )
}
function ServiceFields({
  v,
  set,
  t,
  en,
}: {
  v: Service
  set: (s: Service) => void
  t: Translate
  en: boolean
}) {
  const f = (p: Partial<Service>) => set({ ...v, ...p })
  let m
  try {
    m = serviceMoments(v)
  } catch {
    m = null
  }
  return (
    <>
      <Select
        name={t('การแจกแจงเวลาบริการ', 'Service distribution')}
        value={v.kind}
        items={serviceTypes}
        set={(kind) => f({ kind, components: [], weights: kind === 'mixture' ? v.values.map(() => 1) : [] })}
      />
      {['constant', 'exponential', 'gamma', 'lognormal'].includes(v.kind) && (
        <ServiceSetting en={en} label={t('เวลาเฉลี่ย', 'Mean')} seconds={v.mean} set={(mean) => f({ mean })} />
      )}
      {['gamma', 'lognormal'].includes(v.kind) && (
        <Num name="SD" value={v.sd} set={(sd) => f({ sd })} unit="s" />
      )}
      {['uniform', 'triangular'].includes(v.kind) && (
        <>
          <Num name="Min" value={v.min} set={(min) => f({ min })} unit="s" />
          {v.kind === 'triangular' && <Num name="Mode" value={v.mode} set={(mode) => f({ mode })} unit="s" />}
          <Num name="Max" value={v.max} set={(max) => f({ max })} unit="s" />
        </>
      )}
      {['empirical', 'mixture'].includes(v.kind) && (
        <>
          {!v.components.length && (
            <Numbers
              name={t('เวลาบริการ (วินาที คั่นด้วยจุลภาค)', 'Service values (s, comma separated)')}
              value={v.values}
              set={(values) => f({ values })}
            />
          )}
          <Numbers
            name={t('น้ำหนักแต่ละค่า', 'Corresponding weights')}
            value={v.weights}
            set={(weights) => f({ weights })}
          />
        </>
      )}
      {m && (
        <small>
          Mean {display(m.mean)} s · SD {display(m.sd)} s
        </small>
      )}
    </>
  )
}
export function Inputs({
  s,
  change,
  en,
  advanced,
  load,
  guided,
  example,
  run,
  disabled,
  previewing,
}: {
  advanced: () => void
  load: () => void
  guided?: () => void
  example?: () => void
  run: () => void
  disabled: boolean
  previewing: boolean
} & Settings) {
  const d = s.des,
    a = d.arrival,
    v = d.service,
    t = translate(en)
  const set = (patch: Partial<DesInput>) => change(editSimulation(s, patch))
  const arr = (p: Partial<Arrival>) => set({ arrival: { ...a, ...p } })
  const issues = disabled ? inputIssues(s, en) : []
  const errorFor = (key: string) => issues.find((x) => x.field === 'des.' + key)?.message
  return (
    <aside className="panel controls setup" inert={previewing}>
      <div className="spread subhead">
        <h2>{s.direction === 'in' ? t('ตั้งค่าทางเข้า', 'Entry settings') : t('ตั้งค่าทางออก', 'Exit settings')}</h2>
        <button onClick={advanced} aria-label={t('ตั้งค่าขั้นสูง', 'Advanced settings')}>
          <SlidersHorizontal />
        </button>
      </div>
      {(example || guided) && (
        <button className="wizard-button outline" disabled={disabled} onClick={guided ?? example}>
          <ListChecks />
          {guided
            ? t('กลับไปแบบทีละขั้น', 'Back to guided entry')
            : t('ลองกรอกตัวอย่างทีละขั้น', 'Try a guided example')}
        </button>
      )}
      <Select
        name={t('รูปแบบการมาถึง', 'Arrival process')}
        value={a.kind}
        items={arrivals(t)}
        set={(kind) => arr({ kind, periods: kind === 'platoon' ? [] : a.periods })}
      />
      {a.kind === 'constant' &&
        v.kind === 'constant' &&
        d.lanes === 1 &&
        !d.closures.length &&
        !d.classes.some((c) => c.service) &&
        !d.laneSpecs.length &&
        !d.lossK && <small>D/D/1 · {t('วัดผลตามช่วงเวลาจำลอง', 'Finite observation window')}</small>}
      {a.kind === 'platoon' && (
        <>
          <Num
            name={t('จำนวนรถต่อกลุ่ม', 'Group size')}
            value={a.group}
            error={errorFor('arrival.group')}
            set={(group) => arr({ group })}
            unit={t('คัน', 'veh')}
          />
          <Num
            name={t('ระยะห่างในกลุ่ม', 'Within-group spacing')}
            value={a.spacing}
            error={errorFor('arrival.spacing')}
            set={(spacing) => arr({ spacing })}
            unit={t('วินาที', 's')}
          />
          <Num
            name={t('รอบการมาถึง', 'Cycle')}
            value={a.cycle}
            error={errorFor('arrival.cycle')}
            set={(cycle) => arr({ cycle })}
            unit={t('วินาที', 's')}
          />
        </>
      )}
      {['constant', 'poisson'].includes(a.kind) && (
        <Num
          name={t('อัตรารถเข้า', 'Arrival rate')}
          value={a.rate}
          error={errorFor('arrival.rate')}
          set={(rate) => arr({ rate })}
          unit={t('คัน/ชม.', 'veh/h')}
        />
      )}
      {a.kind === 'fixed' && (
        <Num
          name={t('จำนวนรถในช่วงวัดผล', 'Count in measurement period')}
          value={a.count}
          error={errorFor('arrival.count')}
          set={(count) => arr({ count })}
          unit={t('คัน', 'veh')}
        />
      )}
      {a.kind === 'observed' && (
        <Numbers
          name={t('เวลามาถึง (วินาทีจากเริ่มวัด)', 'Arrival seconds from start')}
          value={a.times}
          set={(times) => arr({ times, classIds: [] })}
        />
      )}
      {(a.kind === 'profile' || a.kind === 'observed') && (
        <button className="outline full" onClick={load}>
          <FileInput />
          {t('นำเข้า / วางตาราง', 'Import / paste')}
        </button>
      )}
      {a.kind === 'profile' && (
        <small>
          {a.periods.length} {t('ช่วงเวลา', 'periods')}
        </small>
      )}
      {v.kind === 'constant' ? (
        <ServiceSetting
          en={en}
          label={t('เวลาบริการคงที่', 'Service time')}
          seconds={v.mean}
          initialUnit={s.guide?.unit}
          set={(mean, unit) =>
            change({
              ...editSimulation(s, { service: { ...v, mean } }),
              guide: s.guide && { ...s.guide, unit },
            })
          }
        />
      ) : (
        <button className="outline full" onClick={advanced}>
          {v.kind} · {t('แก้ไข', 'Edit')}
        </button>
      )}
      <Num
        name={t('ช่องบริการ', 'Service channels')}
        value={d.lanes}
        error={errorFor('lanes') ?? errorFor('lossK')}
        set={(lanes) => set({ lanes })}
        unit={t('ช่อง', 'lanes')}
      />
      <Num
        name={t('ระยะสะสมรถ', 'Available storage')}
        value={d.storage}
        error={errorFor('storage') ?? errorFor('reserve')}
        set={(storage) => set({ storage })}
        unit={t('เมตร', 'm')}
      />
      {d.geometry === 'pitch' && (
        <Num
          name={t('ระยะครอบครองต่อคัน', 'Occupied pitch')}
          value={d.pitch}
          error={errorFor('pitch')}
          set={(pitch) => set({ pitch })}
          unit={t('เมตร', 'm')}
        />
      )}
      <button onClick={advanced} className="outline full">
        <SlidersHorizontal />
        {t('ตั้งค่าขั้นสูง', 'Advanced settings')}
      </button>
      {a.kind !== 'profile' && a.kind !== 'observed' && (
        <button className="outline full" onClick={load}>
          <FileInput />
          {t('นำเข้าปริมาณรถ', 'Import demand')}
        </button>
      )}
      <small>
        {t('ที่มา', 'Source')} · {s.source || t('ค่าเริ่มต้น รอระบุที่มา', 'Default, source required')}
      </small>
      <button className="mobile-run primary full" disabled={disabled} onClick={run}>
        <Play />
        {t('จำลองด้วยค่าที่กรอก', 'Run with these inputs')}
      </button>
    </aside>
  )
}
export function validation(s: Scenario, en: boolean) {
  return inputIssues(s, en)
    .map(({ label, message }) => label + ' — ' + message)
    .join(' · ')
}
function inputIssues(s: Scenario, en: boolean) {
  const r = scenarioSchema.safeParse(s)
  const t = translate(en)
  const fields: Record<string, string> = {
    'des.service.mean': t('เวลาหรืออัตราระบายต่อช่อง', 'Service time or rate per lane'),
    'des.arrival.rate': t('อัตราเข้า (คัน/ชม.)', 'Arrival rate (veh/h)'),
    'des.arrival.count': t('จำนวนรถ', 'Vehicle count'),
    'des.arrival.group': t('จำนวนรถต่อกลุ่ม', 'Vehicles per group'),
    'des.arrival.spacing': t('ระยะห่างในกลุ่ม (วินาที)', 'Within-group spacing (s)'),
    'des.arrival.cycle': t('รอบการมาถึง (วินาที)', 'Arrival cycle (s)'),
    'des.arrival.periods': t('ตารางปริมาณรถ', 'Demand profile'),
    'des.arrival': t('ปริมาณรถ', 'Demand'),
    'des.reserve': t('ระยะเว้น', 'Reserve'),
    'des.lossK': t('ความจุรวม', 'System capacity'),
    'des.lanes': t('จำนวนช่องบริการ', 'Service channels'),
    'des.storage': t('ระยะสะสมรถ (เมตร)', 'Storage length (m)'),
    'des.pitch': t('ระยะครอบครองต่อคัน (เมตร)', 'Occupied length per vehicle (m)'),
    'quick.lambda': t('อัตราการเข้า', 'Arrival rate'),
    'quick.service': t('เวลาหรืออัตราบริการต่อช่อง', 'Service time or rate per channel'),
    'quick.c': t('จำนวนช่องบริการ', 'Service channels'),
  }
  const actions: Record<string, string> = {
    PERIOD_COVERAGE: t(
      'นำเข้าข้อมูลรายช่วงให้ครบตั้งแต่ช่วงอุ่นเครื่องถึงสิ้นสุดการวัด',
      'Import intervals covering warm-up through measurement end.',
    ),
    PLATOON_OVERLAP: t(
      'ลดจำนวนรถหรือระยะห่างเพื่อให้กลุ่มรถไม่ซ้อนรอบ',
      'Reduce group size or spacing to avoid overlapping cycles.',
    ),
    PLATOON_COUNT_MISMATCH: t('ยอดรายช่วงไม่ตรงกับจำนวนรถตามรอบ', 'Counts disagree with the platoon schedule.'),
    RESERVE_EXCEEDS_STORAGE: t('ระยะเว้นมากกว่าพื้นที่สะสมรถ', 'Reserve exceeds available storage.'),
    K_BELOW_LANE_COUNT: t('ความจุรวมต้องไม่น้อยกว่าจำนวนช่องบริการ', 'Capacity must include all service channels.'),
    DES_RUN_SIZE_LIMIT: t(
      'ลดจำนวนรถหรือจำนวนช่องต่อการจำลอง',
      'Reduce the number of vehicles or channels per run.',
    ),
  }
  return r.success
    ? []
    : r.error.issues.slice(0, 4).map((x) => {
        const field = x.path.join('.')
        const msg =
          x.code === 'too_small'
            ? t('ระบุค่าอย่างน้อย ', 'Minimum ') + String(x.minimum)
            : x.code === 'too_big'
              ? t('ระบุค่าไม่เกิน ', 'Maximum ') + String(x.maximum)
              : (actions[x.message] ??
                (x.code === 'custom'
                  ? x.message
                  : t('ตรวจรูปแบบตัวเลขและหน่วย', 'Check the number and its units.')))
        return { field, label: fields[field] ?? field, message: msg }
      })
}
export function Advanced({
  s: base,
  change,
  en,
  close,
  sampling,
}: { close: () => void; sampling?: boolean } & Settings) {
  const [s, edit] = useState(base),
    [tab, tabSet] = useState(sampling ? 3 : 0),
    [json, jsonSet] = useState(''),
    [err, error] = useState('')
  const t = translate(en),
    d = s.des,
    a = d.arrival
  const set = (p: Partial<DesInput>) => edit(editSimulation(s, p))
  const item = <K extends keyof DesInput>(k: K, label: string, unit = '') => (
    <Num name={label} unit={unit} value={Number(d[k])} set={(v) => set({ [k]: v })} />
  )
  const issue = validation(s, en)
  function readRaw() {
    try {
      const input = JSON.parse(json)
      const des = desSchema.parse(input)
      if (JSON.stringify(des) === JSON.stringify(d)) return s
      if ('replications' in input) return editSimulation(s, des)
      const { replications: _runs, ...fields } = des
      return editSimulation({ ...s, autoReplications: true }, fields)
    } catch (e) {
      error(
        t(
          'ตรวจข้อมูลดิบก่อนเปลี่ยนหน้าหรือใช้การตั้งค่า',
          'Check the raw data before switching tabs or applying settings',
        ) +
          ' · ' +
          String(e).slice(0, 400),
      )
      return undefined
    }
  }
  const update = <T,>(rows: T[], i: number, patch: Partial<T>) =>
    rows.map((r, j) => (j === i ? { ...r, ...patch } : r))
  const del = (fn: () => void) => (
    <button aria-label={t('ลบรายการ', 'Remove row')} onClick={fn}>
      <Trash2 />
    </button>
  )
  const sections = [
    t('เวลาและบริการ', 'Time & service'),
    t('รถและพื้นที่', 'Vehicles & storage'),
    t('ช่องและการปิด', 'Lanes & closures'),
    t('การสุ่ม', 'Sampling'),
    t('ข้อมูลดิบ', 'Raw input'),
  ]
  return (
    <Dialog title={t('ตั้งค่าขั้นสูง', 'Advanced settings')} close={close} wide>
      <div className="tabs">
        {sections.map((v, i) => (
          <button
            key={v}
            className={tab === i ? 'active' : ''}
            aria-pressed={tab === i}
            onClick={() => {
              if (tab === i) return
              if (tab === 4) {
                const next = readRaw()
                if (!next) return
                edit(next)
              }
              tabSet(i)
              error('')
              if (i === 4) jsonSet(JSON.stringify(d, null, 2))
            }}
          >
            {v}
          </button>
        ))}
      </div>
      {tab === 0 && (
        <>
          <div className="formgrid">
            {item('duration', t('ช่วงวัดผล', 'Measurement period'), 's')}
            {item('warmup', t('ช่วงอุ่นเครื่อง', 'Warm-up'), 's')}
            {item('drain', t('ติดตามหลังสิ้นช่วง', 'Drain limit'), 's')}
            {item('initialQueue', t('รถตั้งต้นที่รอ', 'Initial waiting'), 'veh')}
            {a.kind === 'platoon' && (
              <>
                <Num
                  name={t('เริ่มกลุ่มแรก', 'First offset')}
                  value={a.offset}
                  set={(offset) => set({ arrival: { ...a, offset } })}
                  unit="s"
                />
                <Num
                  name={t('รถพื้นหลัง Poisson เพิ่มเติม', 'Extra background Poisson')}
                  value={a.backgroundRate}
                  set={(backgroundRate) => set({ arrival: { ...a, backgroundRate } })}
                  unit="veh/h"
                />
              </>
            )}
          </div>
          <h3>{t('บริการต่อคัน', 'Service per vehicle')}</h3>
          <div className="formgrid">
            <ServiceFields t={t} en={en} v={d.service} set={(service) => set({ service })} />
          </div>
          <p>
            {t(
              'ใช้ช่วงห่างระหว่างรถที่ผ่านต่อเนื่องขณะมีคิว รวมเวลาเข้าตำแหน่งครั้งเดียว',
              'Use discharge headways under continuous demand. Include repositioning once.',
            )}
          </p>
          <h3>{t('รถที่รับบริการอยู่ก่อนเริ่ม', 'Initial service in progress')}</h3>
          {d.initial.map((v, i) => (
            <div className="line-fields" key={i}>
              <Select
                name={t('ประเภทรถ', 'Class')}
                value={v.classId}
                set={(classId) => set({ initial: update(d.initial, i, { classId }) })}
                items={Object.fromEntries(d.classes.map((c) => [c.id, c.id]))}
              />
              <Num
                name={t('ช่อง', 'Lane')}
                value={v.lane ?? NaN}
                set={(lane) => set({ initial: update(d.initial, i, { lane }) })}
              />
              <Num
                name={t('เวลาที่เหลือ', 'Remaining')}
                unit="s"
                value={v.remaining ?? NaN}
                set={(remaining) => set({ initial: update(d.initial, i, { remaining }) })}
              />
              {del(() => set({ initial: d.initial.filter((_, j) => j !== i) }))}
            </div>
          ))}
          <button
            className="outline"
            onClick={() =>
              set({
                initial: [
                  ...d.initial,
                  { classId: d.classes[0].id, lane: d.initial.length + 1, remaining: 1 },
                ],
              })
            }
          >
            <Plus />
            {t('เพิ่มรถตั้งต้น', 'Add vehicle')}
          </button>
        </>
      )}
      {tab === 1 && (
        <>
          <div className="formgrid">
            <Select
              name={t('การวัดพื้นที่', 'Storage method')}
              value={d.geometry}
              items={{
                pitch: t('ระยะคงที่รวมช่องว่าง', 'Fixed pitch'),
                actual: t('ความยาวจริง + ช่องว่าง', 'Lengths + gaps'),
              }}
              set={(geometry) => set({ geometry })}
            />
            {item('storage', t('ระยะจากจุดหยุดถึงแนวจำกัด', 'Setback to boundary'), 'm')}
            {item('reserve', t('ระยะเว้น', 'Reserve'), 'm')}
            {d.geometry === 'actual' && item('overhang', t('ส่วนยื่นหน้าจุดหยุด', 'Front overhang'), 'm')}
            {item('splitDistance', t('จุดหยุดถึงจุดแยก', 'Stop to split'), 'm')}
          </div>
          {d.geometry === 'pitch' && (
            <small>
              {t(
                'เลือกความยาวจริงเพื่อใช้ความยาวรถและช่องว่างในการคำนวณ โหมดคงที่ใช้ระยะต่อคันรวมช่องว่างแล้ว',
                'Choose actual geometry to use lengths and gaps. Fixed pitch already includes spacing.',
              )}
            </small>
          )}
          <h3>{t('ประเภทรถและน้ำหนักสัดส่วน', 'Vehicle classes and mix weights')}</h3>
          {d.classes.map((v, i) => (
            <div key={i} className="line-fields">
              <Field name="ID" value={v.id} set={(id) => set({ classes: update(d.classes, i, { id }) })} />
              {(['weight', 'length', 'gap'] as const).map((k, j) => (
                <Num
                  key={k}
                  name={[t('น้ำหนัก', 'Weight'), t('ความยาว', 'Length'), t('ช่องว่าง', 'Gap')][j]}
                  value={v[k]}
                  unit={j ? 'm' : ''}
                  set={(x) => set({ classes: update(d.classes, i, { [k]: x }) })}
                />
              ))}
              {d.classes.length > 1 && del(() => set({ classes: d.classes.filter((_, j) => j !== i) }))}
            </div>
          ))}
          <button
            className="outline"
            onClick={() =>
              set({
                classes: [
                  ...d.classes,
                  { id: 'class' + (d.classes.length + 1), weight: 1, length: 5, gap: 1 },
                ],
              })
            }
          >
            <Plus />
            {t('เพิ่มประเภทรถ', 'Add class')}
          </button>
          <details>
            <summary>{t('เวลาบริการแยกประเภทรถ', 'Class-specific services')}</summary>
            {d.classes.map((v, i) => (
              <div key={i}>
                <h4>{v.id}</h4>
                <Override
                  en={en}
                  t={t}
                  v={v.service}
                  set={(service) => set({ classes: update(d.classes, i, { service }) })}
                />
              </div>
            ))}
          </details>
          <h3>{t('แนววิกฤตอื่น วัดจากจุดหยุด', 'Additional boundaries from stop')}</h3>
          {d.boundaries.map((v, i) => (
            <div key={i} className="line-fields">
              <Field
                name={t('ชื่อแนว', 'Boundary')}
                value={v.name}
                set={(name) => set({ boundaries: update(d.boundaries, i, { name }) })}
              />
              <Num
                name={t('ระยะ', 'Distance')}
                unit="m"
                value={v.distance}
                set={(distance) => set({ boundaries: update(d.boundaries, i, { distance }) })}
              />
              {del(() => set({ boundaries: d.boundaries.filter((_, j) => j !== i) }))}
            </div>
          ))}
          <div className="row wrap">
            {[
              t('ทางเท้า', 'Sidewalk'),
              t('เขตที่ดิน', 'Property'),
              t('ถนนสาธารณะ', 'Public road'),
              t('ทางแยกภายใน', 'Internal junction'),
            ].map((name) => (
              <button
                key={name}
                className="outline"
                onClick={() => set({ boundaries: [...d.boundaries, { name, distance: d.storage }] })}
              >
                <Plus />
                {name}
              </button>
            ))}
          </div>
        </>
      )}
      {tab === 2 && (
        <>
          <div className="formgrid">
            {item('lanes', t('ช่องบริการ', 'Channels'))}
            <Select
              name={t('การเลือกช่อง', 'Queue rule')}
              value={d.queue}
              items={{
                shared: t('แถวร่วม FCFS', 'Shared FCFS'),
                split: t('แยกตามสัดส่วน', 'Fixed split'),
                shortest: t('แถวสั้นที่สุด', 'Shortest'),
                expected: t('รอคาดหมายน้อยที่สุด', 'Expected wait'),
              }}
              set={(queue) => set({ queue })}
            />
            {item('lossK', t('K รวมคันรับบริการ (0 ไม่ปฏิเสธ)', 'Loss K incl. service (0 unlimited)'))}
          </div>
          <h3>{t('ข้อกำหนดรายช่อง', 'Lane overrides')}</h3>
          {d.laneSpecs.map((v, i) => (
            <div className="line-fields" key={i}>
              <Num
                name={t('ช่อง', 'Lane')}
                value={v.lane}
                set={(lane) => set({ laneSpecs: update(d.laneSpecs, i, { lane }) })}
              />
              <Num
                name={t('น้ำหนัก', 'Weight')}
                value={v.weight ?? 1}
                set={(weight) => set({ laneSpecs: update(d.laneSpecs, i, { weight }) })}
              />
              <Field
                name={t('รถที่รับ (เว้นว่าง = ทุกประเภท)', 'Classes (blank = all)')}
                value={v.allowed?.join(',') ?? ''}
                set={(x) =>
                  set({ laneSpecs: update(d.laneSpecs, i, { allowed: x ? x.split(',') : undefined }) })
                }
              />
              {del(() => set({ laneSpecs: d.laneSpecs.filter((_, j) => j !== i) }))}
            </div>
          ))}
          <button
            className="outline"
            onClick={() => set({ laneSpecs: [...d.laneSpecs, { lane: d.laneSpecs.length + 1 }] })}
          >
            <Plus />
            {t('เพิ่มข้อกำหนด', 'Add override')}
          </button>
          {d.laneSpecs.map((v, i) => (
            <details key={i}>
              <summary>
                {t('ช่อง', 'Lane')} {v.lane} · {t('พื้นที่และเวลาบริการเฉพาะ', 'Storage and service overrides')}
              </summary>
              <Field
                type="number"
                name={t('ระยะก่อนหักระยะเว้น (เว้นว่างใช้ค่าหลัก)', 'Gross storage (blank to inherit)')}
                unit="m"
                value={v.storage ?? ''}
                set={(x) =>
                  set({ laneSpecs: update(d.laneSpecs, i, { storage: x === '' ? undefined : Number(x) }) })
                }
              />
              <Override
                en={en}
                t={t}
                v={v.service}
                set={(service) => set({ laneSpecs: update(d.laneSpecs, i, { service }) })}
              />
              <p>
                {t(
                  'ลำดับการใช้ค่า บริการเฉพาะคู่ช่องกับประเภทรถ ตามด้วยประเภทรถ ช่อง และค่าหลัก',
                  'Priority is class at lane, class, lane, then global.',
                )}
              </p>
              {d.classes.map(({ id }) => (
                <div key={id}>
                  <h4>{id}</h4>
                  <Override
                    en={en}
                    t={t}
                    v={v.byClass?.[id]}
                    set={(service) => {
                      const byClass = { ...v.byClass }
                      if (service) byClass[id] = service
                      else delete byClass[id]
                      set({ laneSpecs: update(d.laneSpecs, i, { byClass }) })
                    }}
                  />
                </div>
              ))}
            </details>
          ))}
          <h3>{t('ช่วงหยุดบริการ (วินาทีจากเริ่มวัด)', 'Interruptions (s from measurement start)')}</h3>
          {d.closures.map((c, i) => (
            <div key={i} className="line-fields">
              {(['lane', 'start', 'end'] as const).map((k, j) => (
                <Num
                  key={k}
                  name={[t('ช่อง', 'Lane'), t('เริ่ม', 'Start'), t('สิ้นสุด', 'End')][j]}
                  value={c[k]}
                  negative={!!j}
                  set={(x) => set({ closures: update(d.closures, i, { [k]: x }) })}
                />
              ))}
              <Select
                name={t('ประเภท', 'Type')}
                value={c.kind}
                items={{
                  planned: t('จบคันปัจจุบัน', 'Finish active job'),
                  pause: t('พักและทำต่อ', 'Pause and resume'),
                }}
                set={(kind) => set({ closures: update(d.closures, i, { kind }) })}
              />
              {del(() => set({ closures: d.closures.filter((_, j) => j !== i) }))}
            </div>
          ))}
          <button
            className="outline"
            onClick={() =>
              set({ closures: [...d.closures, { lane: 1, start: 0, end: 60, kind: 'planned' }] })
            }
          >
            <Plus />
            {t('เพิ่มช่วงปิด', 'Add closure')}
          </button>
        </>
      )}
      {tab === 3 && (
        <>
          <div className="formgrid">
            {item('seed', 'Seed')}
            {item('replications', t('จำนวนรอบคงที่', 'Fixed replications'))}
            {item('minRuns', t('ขั้นต่ำ', 'Minimum'))}
            {item('maxRuns', t('เพดาน', 'Ceiling'))}
            {item('precision', t('ความคลาดเคลื่อนเป้าหมาย (สัดส่วน)', 'Target precision (fraction)'))}
            <Select
              name={t('ชุดการสุ่ม', 'Random stream')}
              value={d.phase}
              set={(phase) => set({ phase })}
              items={{ pilot: t('นำร่อง', 'Pilot'), confirm: t('ยืนยันอิสระ', 'Independent confirmation') }}
            />
          </div>
          <p>
            {t(
              'กำหนดจำนวนรอบก่อนรัน ใช้ผลนำร่องวางแผนชุดยืนยันอิสระ ห้ามหยุดเมื่อเห็นผลที่ต้องการ',
              'Prespecify the sample size. Plan an independent fixed-size confirmation from the pilot.',
            )}
          </p>
        </>
      )}
      {tab === 4 && (
        <>
          <p>
            {t(
              'ปรับบริการรายประเภทและรายช่องใน classes[].service, laneSpecs[].service, byClass และระยะรายช่อง storage ใช้รูปแบบเดียวกับ service หลัก',
              'Set classes[].service, laneSpecs[].service, byClass and lane storage. Use the main service structure.',
            )}
          </p>
          <textarea
            aria-label="DES JSON"
            className="code"
            rows={15}
            value={json}
            onChange={(e) => {
              jsonSet(e.target.value)
              error('')
            }}
          />
        </>
      )}
      {(err || (tab !== 4 && issue)) && <Warning>{err || issue}</Warning>}
      <div className="actions">
        <button onClick={close}>{t('ยกเลิก', 'Cancel')}</button>
        <button
          className="primary"
          disabled={tab !== 4 && !!issue}
          onClick={() => {
            const next = tab === 4 ? readRaw() : s
            if (!next) return
            change(next)
            close()
          }}
        >
          {t('ใช้การตั้งค่า', 'Apply settings')}
        </button>
      </div>
    </Dialog>
  )
}
