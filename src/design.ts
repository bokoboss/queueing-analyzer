import { analyze } from './analytical'
import { simulate, serviceMoments } from './des'
import {
  engineVersion,
  inputHash,
  metrics,
  noCriterion,
  scenarioSchema,
  type Criterion,
  type Scenario,
  type Run,
  type ComparisonRow,
} from './domain'
import { step } from './trace'
import { stochastic } from './des/random'
import { seconds, tick } from './des/clock'
import { roundProduct } from './decimal'
import { validService } from './serviceRate'

export type Variable = 'storage' | 'lanes' | 'service' | 'hourly' | 'demand'
export interface Grid {
  variable: Variable
  low: number
  high: number
  increment: number
}
export function gridValues({ low, high, increment }: Grid) {
  const span = (high - low) / increment
  const n = Math.floor(span + 8 * Number.EPSILON * Math.max(1, span)) + 1
  if (![low, high, increment, n].every(Number.isFinite) || low < 0 || high < low || increment <= 0 || n > 200)
    throw new RangeError('GRID_RANGE_1_200')
  const values = Array.from({ length: n }, (_, i) =>
    Math.min(high, Math.max(low, Number((low + increment * i).toPrecision(15)))),
  )
  if (new Set(values).size !== n) throw new RangeError('GRID_UNRESOLVED_STEP')
  return values
}
export function vary(s: Scenario, variable: Variable, v: number): Scenario {
  if (s.mode !== 'des') throw Error('GRID_REQUIRES_DES')
  const d = structuredClone(s.des),
    a = d.arrival
  if (variable === 'service' || variable === 'hourly') {
    if (variable === 'hourly' && !validService(3600 / v)) throw new RangeError('SERVICE_RATE_RANGE')
    if (
      d.laneSpecs.some((l) => l.service || Object.keys(l.byClass ?? {}).length) ||
      d.classes.some((c) => c.service)
    )
      throw Error('SERVICE_OVERRIDES')
    d.service = { ...d.service, kind: 'constant', mean: variable === 'hourly' ? 3600 / v : v }
  } else if (variable === 'demand') {
    // Demand variable is a multiplier. Count cells are rounded individually once.
    if (a.kind === 'observed') throw Error('OBSERVED_FIXED')
    if (a.kind === 'fixed') a.count = roundProduct(v, a.count)
    if (a.kind === 'poisson' || a.kind === 'constant') a.rate *= v
    if (a.kind === 'profile')
      a.periods = a.periods.map((p) => ({
        ...p,
        value: p.unit === 'count' ? roundProduct(v, p.value) : p.value * v,
      }))
    if (a.kind === 'platoon') {
      if (a.periods.length) throw Error('PLATOON_TOTALS_LOCKED')
      a.group = roundProduct(v, a.group)
      a.backgroundRate *= v
    }
  } else if (variable === 'storage') {
    if (d.laneSpecs.some((l) => l.storage != null)) throw Error('LANE_STORAGE_OVERRIDE')
    d.storage = v
  } else d.lanes = v
  return {
    ...s,
    ...(s.guide
      ? {
          guide:
            variable === 'demand' || (variable === 'lanes' && v > 4)
              ? undefined
              : {
                  ...s.guide,
                  unit:
                    variable === 'hourly'
                      ? ('hourly' as const)
                      : variable === 'service'
                        ? ('seconds' as const)
                        : s.guide.unit,
                },
        }
      : {}),
    id: s.id + '-' + variable + '-' + v,
    name: variable + ' · ' + v,
    parentId: s.id,
    des: d,
    sourceType: 'assumption',
  }
}
/** A reviewed limit belongs to its original quantity and population. */
export function freshCriterion(metric: Criterion['metric']): Criterion {
  const [unit, population] = metrics[metric]
  return { ...noCriterion, metric, unit, population }
}
export function assess(criterion: Criterion, value: number | null, ci?: [number, number] | null) {
  if (criterion.metric === 'none') return 'unrated'
  if (
    value === null ||
    !Number.isFinite(value) ||
    !criterion.source.trim() ||
    criterion.unit !== metrics[criterion.metric][0] ||
    criterion.population !== metrics[criterion.metric][1] ||
    !Number.isFinite(criterion.threshold) ||
    criterion.threshold < 0 ||
    (criterion.metric === 'risk' &&
      (!ci || criterion.threshold > 1 || ci[0] < 0 || ci[1] > 1 || value < ci[0] || value > ci[1])) ||
    (ci && (!ci.every(Number.isFinite) || ci[0] > ci[1]))
  )
    return 'insufficient'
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
  const unit = m === 'peakM' || m === 'p95' ? 'm' : m === 'risk' ? 'fraction' : m === 'Lq' ? 'units' : 's'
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
// A zero peak without any traffic does not demonstrate that a design can meet a limit.
export function noDemand(r: Run) {
  if (r.quick) return r.quick.lambda === 0
  const d = r.des
  return (
    !!d && !d.metrics.initial && d.summaries.every((row) => !row.arrivals && !row.peakN && !row.departures)
  )
}
export function decision(s: Scenario, r: Run, c: Criterion) {
  const { metric, value, ci } = resultMetric(r, c)
  if (c.metric === 'none') return 'unrated'
  if ((s.mode === 'quick') !== (metric === 'Wq' || metric === 'Lq')) return 'unsupported'
  if (r.des?.warnings.some((x) => ['SPLIT_BLOCKING_OUT_OF_SCOPE', 'NO_ELIGIBLE_LANE'].includes(x)))
    return 'unsupported'
  const t = r.des?.statistics
  const assessed = assess(c, value, ci)
  if (
    assessed === 'insufficient' ||
    noDemand(r) ||
    r.des?.summaries.some((a) => a.censored > 0) ||
    (t?.random && (t.runs < s.des.minRuns || (['risk', 'meanWait', 'p95'].includes(metric) && !ci)))
  )
    return 'insufficient'
  if (t?.random && (s.des.phase === 'pilot' || (metric === 'risk' && (t.precision ?? 1) > s.des.precision)))
    return 'uncertain'
  return assessed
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
    const state = decision(s, r, c)
    const stats = r.des?.statistics
    const scope = r.quick
      ? c.population + ' · ' + r.quick.scope
      : c.population +
        ' · [0, ' +
        seconds(tick(s.des.duration)) +
        ') s · ' +
        (stats?.random ? s.des.phase : 'deterministic') +
        ' · R=' +
        stats!.runs
    const rule = ci ? 'U_{0.95}' : 'x_{\\mathrm{design}}'
    const basis = ci ? '95% CI [' + ci.join(', ') + '] · upper = ' + ci[1] : 'x = ' + (value ?? 'N/A')
    const warnings = [...(r.des?.warnings ?? r.quick?.warnings ?? [])]
    if (noDemand(r)) warnings.push('NO_DEMAND')
    if (!c.source.trim()) warnings.push('MISSING_CRITERION_SOURCE')
    r.trace.push(
      step(
        runId,
        'criterion',
        unit,
        value,
        rule + (c.operator === '<=' ? '\\le ' : '< ') + '\\theta',
        metric + ' · ' + basis + ' ' + c.operator + ' ' + c.threshold + ' ' + unit + ' → ' + state,
        'เกณฑ์ของโครงการ',
        'Project criterion',
        {
          scope,
          warnings,
          dependencies: metricSteps(r, metric),
          operands: {
            metric,
            threshold: c.threshold,
            operator: c.operator,
            source: c.source,
            status: c.status,
            state,
            pointEstimate: value,
            lower: ci?.[0] ?? null,
            upper: ci?.[1] ?? null,
            ...(stats?.random
              ? {
                  phase: s.des.phase,
                  seed: s.des.seed,
                  runs: stats.runs,
                  minRuns: s.des.minRuns,
                  ...(metric === 'risk'
                    ? { precision: stats.precision, target: s.des.precision, maxRuns: s.des.maxRuns }
                    : {}),
                }
              : {}),
          },
          sourceRefs: c.source.trim() ? [c.source] : [],
          noteTh:
            (ci ? 'เทียบขอบบนของช่วงความเชื่อมั่น 95% กับเกณฑ์ หากช่วงคร่อมเกณฑ์ให้ทบทวน ' : '') +
            'ทบทวนเกณฑ์และหลักฐานภาคสนามก่อนนำไปใช้',
          noteEn:
            (ci ? 'Compare the upper 95% confidence bound. A straddling interval is inconclusive. ' : '') +
            'Review criterion and field evidence before use.',
        },
      ),
    )
  }
  return r
}
export function optimum(rows: ComparisonRow[], variable: Variable) {
  const qualified = rows.filter((r) => r.testValue != null && r.assessment === 'pass')
  const direction = variable === 'storage' || variable === 'lanes' || variable === 'hourly' ? 1 : -1
  return qualified.sort((a, b) => direction * (a.testValue! - b.testValue!))[0]
}

/** The worker result retains the applied design request independently of the current UI draft. */
export function appliedGrid(rows: ComparisonRow[]): Grid | undefined {
  const meta = rows.find((row) => row.runId)?.trace.find((t) => t.stepId === 'delta')?.operands
  if (!meta?.gridVariable) return
  return {
    variable: meta.gridVariable as Variable,
    low: Number(meta.gridLow),
    high: Number(meta.gridHigh),
    increment: Number(meta.gridIncrement),
  }
}

function compatible(base: ComparisonRow, s: Scenario, metric: string) {
  if (!base.runId || base.metric !== metric || s.mode !== base.scenario.mode) return false
  const b = base.scenario
  if (s.mode === 'quick')
    return s.quick.unit === b.quick.unit && (metric !== 'Lq' || s.quick.independent === b.quick.independent)
  if (tick(s.des.duration) !== tick(b.des.duration)) return false
  // A sample maximum grows with the number of runs even at identical inputs.
  if (
    (metric === 'peakM' || metric === 'exceed') &&
    stochastic(s.des) &&
    stochastic(b.des) &&
    s.des.replications !== b.des.replications
  )
    return false
  return true
}

export async function compare(
  scenarios: Scenario[],
  criterion: Criterion,
  grid?: Grid,
  progress?: (i: number, n: number) => void,
) {
  const rows: ComparisonRow[] = []
  if (!scenarios.length) return rows
  // Freeze the caller's inputs at dispatch, including when the engine is used outside a Worker.
  scenarios = structuredClone(scenarios)
  criterion = structuredClone(criterion)
  if (grid) grid = { ...grid }
  const tests = grid ? gridValues(grid) : []
  const n = grid ? tests.length + 1 : scenarios.length
  // Screen on a pilot stream. Only one selected stochastic candidate gets a fixed
  // independent confirmation. Never try a second candidate after seeing its result.
  let pick: ComparisonRow | undefined
  for (let i = 0; i < n || (i === n && pick != null); i++) {
    const confirming = i === n
    const testValue = confirming ? pick!.testValue : grid && i ? tests[i - 1] : undefined
    let s = { ...(grid ? scenarios[0] : scenarios[i]), criterion }
    try {
      if (grid && testValue != null) s = vary(s, grid.variable, testValue)
      const isRandom = !!grid && s.mode === 'des' && stochastic(s.des)
      // Lock the confirmation count before the first confirmation draw. Only
      // the Wilson risk criterion uses the pilot's proportion-based estimate.
      const target =
        confirming && criterion.metric === 'risk'
          ? pick!.trace.find((t) => t.metricId === 'suggestedRuns')?.rawValue
          : null
      const runs = confirming ? Math.max(s.des.replications, target ?? 0) : s.des.replications
      if (isRandom)
        s = {
          ...s,
          des: { ...s.des, replications: runs, phase: confirming ? 'confirm' : 'pilot' },
          name: confirming ? s.name + ' · confirm' : s.name,
        }
      const r = await calculate(s)
      const { metric, value, unit, ci } = resultMetric(r, criterion)
      let baseline: ComparisonRow | undefined = rows[0]
      let pairedBaseline: ComparisonRow['pairedBaseline']
      // Confirmation uses the same baseline inputs on the independent stream,
      // with a fresh matched sample. Never subtract the screened pilot estimate.
      if (confirming && baseline?.runId && stochastic(baseline.scenario.des)) {
        const base = {
          ...baseline.scenario,
          des: { ...baseline.scenario.des, phase: 'confirm' as const, replications: runs },
        }
        const paired = await calculate(base)
        pairedBaseline = {
          runId: paired.runId,
          inputHash: paired.inputHash,
          created: paired.created,
          scenario: base,
          trace: paired.trace,
        }
        baseline = { ...baseline, scenario: base, runId: paired.runId, ...resultMetric(paired, criterion) }
      }
      const same = !baseline || compatible(baseline, s, metric)
      const b = baseline ? baseline.value : value
      const delta = !same || b == null || value == null ? null : value - b
      const percent = delta == null || !b ? null : (100 * delta) / b
      const phase = r.des?.statistics.random ? s.des.phase : 'deterministic'
      const baseId = baseline?.runId ?? r.runId
      const opts = {
        scope:
          metric +
          ' · ' +
          (criterion.population || metric) +
          ' · ' +
          (r.quick?.scope ?? phase + ' · R=' + runs),
        operands: {
          baseline: baseline?.name ?? s.name,
          baselineRunId: baseId,
          ...(grid
            ? {
                gridVariable: grid.variable,
                gridLow: grid.low,
                gridHigh: grid.high,
                gridIncrement: grid.increment,
                testValue: testValue ?? null,
              }
            : {}),
          ...(r.des ? { seed: s.des.seed, phase, runs } : {}),
          b,
          value,
          threshold: criterion.threshold,
          source: criterion.source,
        },
        sourceRefs: [...new Set([baseId, r.runId].filter(Boolean))],
        dependencies: [...metricSteps(r, metric), ...(criterion.metric === 'none' ? [] : ['criterion'])],
        warnings: !same ? ['INCOMPATIBLE_BASELINE'] : [],
      }
      const trace = [
        ...r.trace,
        step(
          r.runId,
          'delta',
          unit,
          delta,
          'x-x_0',
          delta == null ? 'N/A' : value + ' − ' + b,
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
          percent != null ? '100 × ' + delta + ' / ' + b : 'N/A',
          'การเปลี่ยนแปลงจากฐาน',
          'Relative change',
          { ...opts, dependencies: ['delta'] },
        ),
      ]
      const d = r.des,
        t = d?.statistics
      let assessment = decision(s, r, criterion)
      const exceedsCap = criterion.metric === 'risk' && (t?.suggestedRuns ?? 0) > s.des.maxRuns
      if (
        isRandom &&
        !confirming &&
        !exceedsCap &&
        testValue != null &&
        assessment === 'uncertain' &&
        assess(criterion, value, ci) === 'pass'
      )
        assessment = 'candidate'
      if (assessment === 'candidate') {
        const proposed = criterion.metric === 'risk' ? Math.max(runs, t!.suggestedRuns ?? 0) : runs
        trace.push(
          step(
            r.runId,
            'screening',
            'runs',
            proposed,
            'R_{\\mathrm{confirm}}',
            'pilot · ' + metric + ' · candidate · R = ' + proposed,
            'จำนวนรอบที่กำหนดก่อนยืนยันอิสระ',
            'Proposed fixed independent confirmation count',
            {
              scope: opts.scope,
              dependencies: ['criterion', ...(criterion.metric === 'risk' ? ['suggestedRuns'] : [])],
              operands: { pilotRuns: runs, planned: proposed, cap: s.des.maxRuns },
              noteTh: 'ผลคัดกรองยังไม่ใช่การยืนยันผ่าน',
              noteEn: 'Screening alone cannot confirm compliance.',
            },
          ),
        )
      }
      const reason = !same
        ? 'INCOMPATIBLE_BASELINE'
        : exceedsCap
          ? 'PILOT_EXCEEDS_RUN_LIMIT'
          : isRandom
            ? confirming
              ? 'INDEPENDENT_CONFIRMATION'
              : 'PILOT'
            : ''
      const flags = (d?.warnings ?? r.quick?.warnings ?? []).filter(
        (code) =>
          [
            'SPLIT_BLOCKING_OUT_OF_SCOPE',
            'NO_ELIGIBLE_LANE',
            'CENSORED',
            'NO_STEADY_STATE',
            'BELOW_MINIMUM_REPLICATIONS',
          ].includes(code) ||
          (code === 'RISK_PRECISION_UNMET' && criterion.metric === 'risk'),
      )
      if (noDemand(r)) flags.push('NO_DEMAND')
      rows.push({
        runId: r.runId,
        inputHash: r.inputHash,
        created: r.created,
        pairedBaseline,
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
        reason: [reason, ...flags, confirming ? 'x0 = ' + (b ?? 'N/A') + ' ' + unit + ' · ' + baseId : '']
          .filter(Boolean)
          .join(' · '),
        trace,
        summary: {
          wait: t?.meanWait ?? r.quick?.Wq ?? null,
          peak: t?.maxPeak ?? null,
          exceed: t?.meanExceed ?? null,
          storage: s.des.laneSpecs.some((l) => l.storage != null) ? null : (d?.metrics.storage ?? null),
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
