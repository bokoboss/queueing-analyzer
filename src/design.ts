import { analyze } from './analytical'
import { simulate, serviceMoments } from './des'
import {
  engineVersion,
  inputHash,
  scenarioSchema,
  type Criterion,
  type Scenario,
  type Run,
  type ComparisonRow,
} from './domain'
import { step } from './trace'
import { stochastic } from './des/random'

export type Variable = 'storage' | 'lanes' | 'service' | 'demand'
export interface Grid {
  variable: Variable
  low: number
  high: number
  increment: number
}
export function gridValues({ low, high, increment }: Grid) {
  const n = Math.floor((high - low) / increment + 1e-9) + 1
  if (![low, high, increment, n].every(Number.isFinite) || low < 0 || high < low || increment <= 0 || n > 200)
    throw new RangeError('GRID_RANGE_1_200')
  return Array.from({ length: n }, (_, i) => Number((low + increment * i).toPrecision(13)))
}
export function vary(s: Scenario, variable: Variable, v: number): Scenario {
  const d = structuredClone(s.des),
    a = d.arrival
  if (variable === 'service') {
    if (
      d.laneSpecs.some((l) => l.service || Object.keys(l.byClass ?? {}).length) ||
      d.classes.some((c) => c.service)
    )
      throw Error('SERVICE_OVERRIDES')
    d.service = { ...d.service, kind: 'constant', mean: v }
  } else if (variable === 'demand') {
    // Demand variable is a multiplier. Count cells are rounded individually once.
    if (a.kind === 'observed') throw Error('OBSERVED_FIXED')
    if (a.kind === 'fixed') a.count = Math.round(a.count * v)
    if (a.kind === 'poisson' || a.kind === 'constant') a.rate *= v
    if (a.kind === 'profile')
      a.periods = a.periods.map((p) => ({
        ...p,
        value: p.unit === 'count' ? Math.round(p.value * v) : p.value * v,
      }))
    if (a.kind === 'platoon') {
      if (a.periods.length) throw Error('PLATOON_TOTALS_LOCKED')
      a.group = Math.round(a.group * v)
      a.backgroundRate *= v
    }
  } else if (variable === 'storage') {
    if (d.laneSpecs.some((l) => l.storage != null)) throw Error('LANE_STORAGE_OVERRIDE')
    d.storage = v
  } else d.lanes = v
  return {
    ...s,
    id: s.id + '-' + variable + '-' + v,
    name: variable + ' · ' + v,
    parentId: s.id,
    des: d,
    sourceType: 'assumption',
  }
}
export function assess(criterion: Criterion, value: number | null, ci?: [number, number] | null) {
  if (criterion.metric === 'none') return 'unrated'
  if (value === null || !criterion.source.trim()) return 'insufficient'
  const within = (x: number) =>
    criterion.operator === '<' ? x < criterion.threshold : x <= criterion.threshold
  if (ci && !within(ci[1]) && within(ci[0])) return 'uncertain'
  return within(ci ? ci[1] : value) ? 'pass' : 'exceeds'
}
export function resultMetric(r: Run, c: Criterion) {
  const m = c.metric === 'none' ? (r.des ? 'peakM' : 'Wq') : c.metric
  const d = r.des,
    t = d?.statistics
  if (r.quick && (m === 'Lq' || m === 'Wq'))
    return { metric: m, value: r.quick[m], unit: m === 'Wq' ? 's' : r.quick.unit, ci: null }
  const unit = m === 'peakM' || m === 'p95' ? 'm' : m === 'risk' ? 'fraction' : 's'
  if (!t || !d || m === 'Lq' || m === 'Wq') return { metric: m, value: null, unit, ci: null }
  const value = {
    peakM: t.maxPeak,
    p95: t.peak.p95,
    exceed: d.summaries.reduce((a, b) => Math.max(a, b.exceed), 0),
    meanWait: t.meanWait,
    risk: t.risk,
  }[m]
  const ci = !t.random
    ? null
    : m === 'meanWait'
      ? t.waitCI
      : m === 'p95'
        ? t.p95CI
        : m === 'risk'
          ? t.wilson
          : null
  return { metric: m, value, unit, ci }
}
export function decision(s: Scenario, r: Run, c: Criterion) {
  const { metric, value, ci } = resultMetric(r, c)
  if (c.metric === 'none') return 'unrated'
  if (r.des?.warnings.some((x) => ['SPLIT_BLOCKING_OUT_OF_SCOPE', 'NO_ELIGIBLE_LANE'].includes(x)))
    return 'unsupported'
  const t = r.des?.statistics
  if (
    r.des?.summaries.some((a) => a.censored > 0) ||
    (t?.random && (t.runs < s.des.minRuns || (['risk', 'meanWait', 'p95'].includes(metric) && !ci)))
  )
    return 'insufficient'
  if (t?.random && (s.des.phase === 'pilot' || (metric === 'risk' && (t.precision ?? 1) > s.des.precision)))
    return 'uncertain'
  return assess(c, value, ci)
}
function metricSteps(r: Run, metric: string) {
  const key: Record<string, string[]> = {
    peakM: ['maxPeak'],
    exceed: ['maxExceed'],
    meanWait: ['stats.meanWait', 'waitCI.0', 'waitCI.1'],
    risk: ['risk', 'wilson.0', 'wilson.1', 'precision'],
    p95: ['peak.p95', 'p95CI.0', 'p95CI.1'],
  }
  return (key[metric] ?? [metric]).filter((id) => r.trace.some((x) => x.stepId === id || x.metricId === id))
}
export async function calculate(
  s: Scenario,
  replication = 1,
  progress?: (i: number, n: number) => void,
): Promise<Run> {
  s = scenarioSchema.parse(s)
  const hash = await inputHash(s),
    created = new Date().toISOString()
  const runId = hash.slice(0, 12) + '-' + replication + '-' + crypto.randomUUID().slice(0, 8)
  const base = { engineVersion, inputHash: hash, created, runId, scenarioId: s.id }
  const r: Run = { ...base, trace: [] }
  if (s.mode === 'quick') r.quick = analyze(s.quick, runId)
  else r.des = simulate(s.des, runId, replication, progress)
  r.trace = [...(r.des ?? r.quick)!.trace]
  const c = s.criterion
  if (c.metric !== 'none') {
    const { metric, value, unit, ci } = resultMetric(r, c)
    r.trace.push(
      step(
        runId,
        'criterion',
        unit,
        value,
        'x_{\\mathrm{design}}',
        metric +
          ' ' +
          (ci ? JSON.stringify(ci) : value) +
          ' ' +
          c.operator +
          ' ' +
          c.threshold +
          ' → ' +
          decision(s, r, c),
        'เกณฑ์ของโครงการ',
        'Project criterion',
        {
          scope: c.population,
          dependencies: metricSteps(r, metric),
          operands: {
            metric,
            threshold: c.threshold,
            operator: c.operator,
            source: c.source,
            status: c.status,
          },
          sourceRefs: [c.source],
          noteTh: 'ทบทวนเกณฑ์และหลักฐานภาคสนามก่อนนำไปใช้',
          noteEn: 'Review criterion and field evidence before use.',
        },
      ),
    )
  }
  return r
}
export function optimum(rows: ComparisonRow[], variable: Variable) {
  const qualified = rows.filter((r) => r.testValue != null && r.assessment === 'pass')
  const direction = variable === 'storage' || variable === 'lanes' ? 1 : -1
  return qualified.sort((a, b) => direction * (a.testValue! - b.testValue!))[0]
}
export async function compare(
  scenarios: Scenario[],
  criterion: Criterion,
  grid?: Grid,
  progress?: (i: number, n: number) => void,
) {
  const rows: ComparisonRow[] = []
  const tests = grid ? gridValues(grid) : []
  const n = grid ? tests.length + 1 : scenarios.length
  // Screen on a pilot stream. Only one selected stochastic candidate gets a fixed
  // independent confirmation. Never try a second candidate after seeing its result.
  let pick: ComparisonRow | undefined
  for (let i = 0; i < n || (i === n && pick != null); i++) {
    const confirming = i === n
    const testValue = confirming ? pick!.testValue : grid && i ? tests[i - 1] : undefined
    let s = grid ? scenarios[0] : scenarios[i]
    try {
      if (grid && testValue != null) s = vary(s, grid.variable, testValue)
      s = { ...s, criterion }
      const isRandom = !!grid && s.mode === 'des' && stochastic(s.des)
      if (isRandom)
        s = {
          ...s,
          des: { ...s.des, phase: confirming ? 'confirm' : 'pilot' },
          name: confirming ? s.name + ' · confirm' : s.name,
        }
      const r = await calculate(s)
      const { metric, value, unit, ci } = resultMetric(r, criterion)
      const baseline = rows[0]
      const same =
        !baseline ||
        (baseline.metric === metric &&
          s.mode === baseline.scenario.mode &&
          (s.mode === 'quick'
            ? s.quick.unit === baseline.scenario.quick.unit
            : s.des.duration === baseline.scenario.des.duration))
      const b = baseline ? baseline.value : value
      const delta = !same || b == null || value == null ? null : value - b
      const percent = delta == null || !b ? null : (100 * delta) / b
      const opts = {
        scope: metric,
        operands: {
          baseline: baseline?.name ?? s.name,
          b,
          value,
          threshold: criterion.threshold,
          source: criterion.source,
        },
        sourceRefs: [baseline?.runId ?? r.runId, r.runId],
        dependencies: metricSteps(r, metric),
      }
      const trace = [
        ...r.trace,
        step(
          r.runId,
          'delta',
          unit,
          delta,
          'x-x_0',
          value + ' − ' + b,
          'ส่วนต่างจากฐาน',
          'Baseline difference',
          opts,
        ),
        step(
          r.runId,
          'percent',
          '%',
          percent,
          '100\\Delta/x_0',
          b ? '100 × ' + delta + ' / ' + b : 'N/A',
          'การเปลี่ยนแปลงจากฐาน',
          'Relative change',
          { ...opts, dependencies: ['delta'] },
        ),
      ]
      const d = r.des,
        t = d?.statistics
      let assessment = decision(s, r, criterion)
      if (
        isRandom &&
        !confirming &&
        testValue != null &&
        assessment === 'uncertain' &&
        assess(criterion, value, ci) === 'pass'
      )
        assessment = 'candidate'
      rows.push({
        runId: r.runId,
        scenario: s,
        testValue,
        name: s.name,
        metric,
        unit,
        value,
        delta,
        percent,
        ci,
        assessment,
        reason: !same
          ? 'INCOMPATIBLE_BASELINE'
          : isRandom
            ? confirming
              ? 'INDEPENDENT_CONFIRMATION'
              : 'PILOT'
            : '',
        trace,
        summary: {
          wait: t?.meanWait ?? r.quick?.Wq ?? null,
          peak: t?.maxPeak ?? null,
          exceed: t?.meanExceed ?? null,
          storage: d?.metrics.storage ?? null,
          service: s.mode === 'des' ? serviceMoments(s.des.service).mean : s.quick.service,
        },
      })
    } catch (e) {
      rows.push({
        runId: '',
        scenario: s,
        name: testValue != null ? grid!.variable + ' · ' + testValue : s.name,
        metric: criterion.metric,
        unit: criterion.unit,
        value: null,
        delta: null,
        percent: null,
        testValue,
        assessment: 'unsupported',
        trace: [],
        reason: String(e).slice(0, 400),
        summary: { wait: null, peak: null, storage: null, exceed: null, service: null },
      })
    }
    if (grid && i === n - 1)
      pick = optimum(
        rows.filter((r) => r.assessment === 'candidate').map((r) => ({ ...r, assessment: 'pass' })),
        grid.variable,
      )
    progress?.(i + 1, pick ? n + 1 : n)
  }
  return rows
}
