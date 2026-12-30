import { defaultRandomRuns, desSchema } from './des'
import { tick } from './des/clock'
import { scenario, newProject, scenarioSchema, snapshot, type Scenario, type Project } from './domain'
import { translate } from './ui'
import { refreshTrial } from './guided/alternatives'
import {
  fresh,
  clock,
  readTime,
  arrivalTimes,
  groupValues,
  demand,
  describe,
  period,
  modes,
  usesSampleRows,
  problemAt,
  type Draft,
  type Demand,
  type Mode,
} from './guided/model'

function schedule(d: Draft, v: Demand, mode: Mode) {
  if (mode === 'fixed' && d.input === 'total') return { kind: 'fixed', count: v.count }
  if (mode === 'fixed' || (mode === 'even' && v.parts.length <= 10000))
    return {
      kind: 'profile',
      periods: v.parts.map(({ start, end, count }) => ({
        start,
        end,
        kind: mode === 'fixed' ? 'fixed' : 'constant',
        unit: 'count',
        value: count,
      })),
    }
  if (mode === 'group' && v.parts.length === 1) {
    const { size, gap } = groupValues(d, v)
    // The native platoon model repeats indefinitely. Use it only for complete groups and an exact millisecond cycle.
    const cycle = (tick(period(d)) * size) / v.count
    if (v.count % size === 0 && Number.isInteger(cycle))
      return { kind: 'platoon', group: size, spacing: gap, cycle: cycle / 1000 }
  }
  // A per-vehicle schedule preserves the last partial group and every count in a pasted table.
  return { kind: 'observed', times: arrivalTimes(d, v, mode) }
}

function inputs(d: Draft, v: Demand, mode: Mode) {
  return {
    duration: period(d),
    initialQueue: +d.initial,
    lanes: d.lanes,
    queue: 'shortest',
    arrival: schedule(d, v, mode),
    replications: mode === 'fixed' ? defaultRandomRuns : 1,
    service: { kind: 'constant', mean: +d.service },
    storage: +d.storage,
    pitch: +d.pitch,
  }
}

export function guidedScenario(d: Draft, en = false, previous?: Scenario, selected?: Mode): Scenario {
  const t = translate(en)
  for (const step of [0, 1, 2, 3]) {
    const issue = Object.values(problemAt(d, step, en))[0]
    if (issue) throw new Error(issue)
  }
  const v = demand(d, en)
  if ('reason' in v) throw new Error(v.reason)
  const choices = modes(d, v)
  const preferred = selected ?? previous?.guide?.mode
  const grouped = choices.includes('group')
  const mode = preferred && choices.includes(preferred) ? preferred : grouped ? 'group' : choices[0]
  const { size, gap } = grouped ? groupValues(d, v) : { size: 10, gap: 2 }
  const sample = usesSampleRows(d) || (previous?.sourceType === 'synthetic' && !previous.guide?.sample)
  const base = previous ?? scenario(t('กรณีฐาน', 'Baseline'))
  const sourceType = sample ? 'synthetic' : mode === 'times' ? 'user' : 'assumption'
  const origin = t('กรอกทีละขั้น', 'Guided entry')
  const rule = describe(d, v, mode, en)
  const newSource = [origin, sample ? t('ข้อมูลตัวอย่าง', 'Sample data') : '', rule].filter(Boolean).join(' · ')
  const { demandImport: _old, ...rest } = base
  const next = scenarioSchema.parse({
    ...rest,
    gateId: d.gate.trim().replace(/^(ประตู|gate)\s+(?=\S)/i, ''),
    direction: d.direction === 'เข้า' ? 'in' : 'out',
    start: clock(readTime(d.start), false),
    mode: 'des',
    sourceType,
    source:
      previous &&
      !previous.source.startsWith('กรอกทีละขั้น ·') &&
      !previous.source.startsWith('Guided entry ·') &&
      previous.source
        ? previous.source
        : newSource,
    guide: {
      input: d.input,
      mode,
      unsure: choices.length > 1,
      unit: d.serviceUnit,
      size,
      gap,
      parts: v.parts.map((x) => [x.end, x.count]),
      sample: usesSampleRows(d),
    },
    des: inputs(d, v, mode),
    ...(mode === 'fixed' && { autoReplications: true }),
  })
  // Reviewing an unchanged run (including a display-unit switch) preserves the declared evidence.
  if (
    previous &&
    previous.guide?.sample === next.guide?.sample &&
    previous.guide?.input === d.input &&
    previous.gateId === next.gateId &&
    previous.direction === next.direction &&
    previous.start === next.start &&
    JSON.stringify(previous.des) === JSON.stringify(next.des)
  ) {
    return { ...next, sourceType: previous.sourceType, source: previous.source }
  }
  return next
}

export function guidedProject(d: Draft, en: boolean, project?: Project, previous?: Scenario) {
  const s = guidedScenario(d, en, previous)
  if (project && previous) return snapshot(project, refreshTrial(previous, s))
  const p = project ?? newProject((d.gate.trim() + ' · ' + s.start + ' · ' + s.date).slice(0, 256))
  return { ...p, revision: p.revision + Number(!!project), activeId: s.id, scenarios: [...p.scenarios, s] }
}

export function gateLabel(gate: string, en: boolean) {
  return /^(ประตู|gate\b)/i.test(gate) ? gate : (en ? 'Gate ' : 'ประตู ') + gate
}

// Imported and manually edited projects must never lose advanced parameters on an edit in the wizard.
export function guidedDraft(s: Scenario, en = false): Draft | undefined {
  const g = s.guide
  if (
    !g ||
    s.des.duration >= 86400 ||
    s.des.duration % 60 ||
    s.des.arrival.times.length > 10000 ||
    s.demandImport
  )
    return
  if (
    (g.input === 'total' && (g.parts.length !== 1 || g.parts[0][0] !== s.des.duration)) ||
    (g.input === 'times' && g.parts.length)
  )
    return
  const origin = readTime(s.start)
  const at = (offset: number) => clock(origin + offset, offset % 60 !== 0)
  const table =
    g.input === 'table'
      ? g.parts.map(([end, n], i) => [at(i ? g.parts[i - 1][0] : 0), at(end), n].join('\t')).join('\n')
      : ''
  const times = g.input === 'times' ? s.des.arrival.times.map(at).join('\n') : ''
  const total = g.input === 'total' ? String(g.parts[0]?.[1] ?? '') : ''
  const label = gateLabel(s.gateId, en)
  const d: Draft = {
    ...fresh,
    gate: label.length <= 256 ? label : s.gateId,
    direction: s.direction === 'in' ? 'เข้า' : 'ออก',
    start: s.start,
    end: at(s.des.duration),
    input: g.input,
    table,
    total,
    times,
    sampleRows: { table: g.sample && g.input === 'table', times: g.sample && g.input === 'times' },
    zero: g.parts.every((p) => !p[1]),
    pattern: g.unsure ? 'unsure' : g.mode === 'times' || g.mode === 'fixed' ? '' : g.mode,
    size: String(g.size),
    gap: String(g.gap),
    serviceUnit: g.unit,
    service: String(s.des.service.mean),
    storage: String(s.des.storage),
    pitch: String(s.des.pitch),
    lanes: s.des.lanes,
    initial: String(s.des.initialQueue),
  }
  const v = demand(d, en)
  if ('reason' in v || !modes(d, v).includes(g.mode) || g.unsure !== modes(d, v).length > 1) return
  if ([0, 1, 2, 3].some((step) => Object.keys(problemAt(d, step, en)).length)) return
  const original = desSchema.safeParse(s.des)
  const restored = desSchema.safeParse(inputs(d, v, g.mode))
  if (
    !original.success ||
    !restored.success ||
    JSON.stringify(restored.data) !== JSON.stringify(original.data)
  )
    return
  return d
}

export function arrivalDescription(s: Scenario, en: boolean) {
  const d = guidedDraft(s, en)
  if (!d || !s.guide) return ''
  const v = demand(d, en)
  return 'reason' in v ? '' : describe(d, v, s.guide.mode, en)
}

// A total is a count over the entire window, not a repeating rate. Rebuild from
// the saved inputs before editing the duration, while the old schedule is valid.
export function guidedPeriod(previous: Scenario, start: string, duration: number, en = false) {
  if (previous.guide?.input !== 'total') return
  const d = guidedDraft(previous, en)
  if (!d) return
  const t = translate(en)
  const origin = readTime(start)
  if (!Number.isFinite(origin))
    return { error: t('กรอกเวลาเริ่มวัดผล เช่น 07:00', 'Enter a start time, for example 07:00.') }
  if (!Number.isFinite(duration) || duration < 60 || duration % 60 || duration >= 86400)
    return {
      error: t(
        'ระยะเวลาวัดต้องเป็นนาทีเต็มและสั้นกว่า 24 ชั่วโมง กรอกเป็นวินาที เช่น 1,800 สำหรับ 30 นาที',
        'Enter a period of whole minutes under 24 hours. Use seconds, for example 1,800 for 30 minutes.',
      ),
    }
  const draft = { ...d, start, end: clock(origin + duration, false) }
  const gap = problemAt(draft, 2, en).gap
  if (gap)
    return {
      error: gap + t(' หรือเพิ่มระยะเวลาวัด', ' Or extend the period.'),
    }
  const unchanged = previous.des.duration === duration && previous.start === start
  return { draft, scenario: unchanged ? previous : guidedScenario(draft, en, previous) }
}
