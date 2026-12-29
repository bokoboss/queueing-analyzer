import { expect, test } from 'vitest'
import {
  appliedGrid,
  assess,
  calculate,
  compare,
  decision,
  freshCriterion,
  gridValues,
  optimum,
  resultMetric,
} from '../src/design'
import { examples, metrics, noCriterion, type Criterion, type Metric } from '../src/domain'

const limit = (metric: Metric, threshold = 0): Criterion => ({
  ...noCriterion,
  metric,
  threshold,
  source: 'Review fixture',
  unit: metrics[metric][0],
  population: metrics[metric][1],
})

test('Wilson decisions require a sourced, ordered interval and respect its exact boundary', () => {
  const c = limit('risk', 0.12)
  expect(assess(c, 0)).toBe('insufficient')
  expect(assess(c, 0.1, [0.2, 0.04])).toBe('insufficient')
  expect(assess(c, 0.1, [0.04, NaN])).toBe('insufficient')
  expect(assess(c, 0.1, [-0.1, 0.11])).toBe('insufficient')
  expect(assess(c, 0.1, [0.01, 0.02])).toBe('insufficient')
  expect(assess({ ...c, source: '  ' }, 0.1, [0.04, 0.12])).toBe('insufficient')
  expect(assess(c, 0.1, [0.04, 0.12])).toBe('pass')
  expect(assess({ ...c, operator: '<' }, 0.1, [0.04, 0.12])).toBe('uncertain')
  expect(assess({ ...c, operator: '<' }, 0.13, [0.12, 0.14])).toBe('exceeds')
})

test('a new metric gets a fresh draft, with the actual DES clock used in its criterion scope', async () => {
  expect(freshCriterion('risk')).toEqual({
    ...noCriterion,
    metric: 'risk',
    unit: 'fraction',
    population: metrics.risk[1],
  })
  expect(assess({ ...limit('peakM', 60), unit: 's' }, 1)).toBe('insufficient')
  expect(assess({ ...limit('peakM', 60), population: metrics.p95[1] }, 1)).toBe('insufficient')
  const [a, b] = examples().scenarios
  a.des.duration += 0.0004
  const rows = await compare([a, b], limit('peakM', 60))
  expect(rows[0].trace.find((t) => t.stepId === 'criterion')!.scope).toContain('[0, 3600) s')
  expect(rows[1].delta).not.toBeNull()
})

test('confirmation is fixed before draws and compared with the matched confirmation baseline', async () => {
  const s = examples().scenarios[0]
  Object.assign(s.des, { replications: 30, precision: 0.05, maxRuns: 600 })
  s.des.arrival.kind = 'fixed'
  s.des.arrival.count = 30
  const grid = { variable: 'service' as const, low: 4, high: 5, increment: 1 }
  const risk = limit('risk', 0.4)
  const rows = await compare([s], risk, grid)
  expect(appliedGrid(rows)).toEqual(grid)
  expect(rows).toHaveLength(4)
  const [, , pilot, confirmed] = rows
  const planned = pilot.trace.find((t) => t.stepId === 'suggestedRuns')!.rawValue!
  expect(planned).toBeGreaterThan(30)
  expect(confirmed.scenario.des.replications).toBe(planned)
  expect(confirmed.scenario.des.phase).toBe('confirm')
  expect(confirmed.reason).toContain('INDEPENDENT_CONFIRMATION')
  expect(rows.filter((r) => r.assessment === 'pass')).toHaveLength(1)
  const baseline = await calculate({
    ...s,
    criterion: risk,
    des: { ...s.des, replications: planned, phase: 'confirm' },
  })
  const delta = confirmed.trace.find((t) => t.stepId === 'delta')!
  expect(delta.operands.b).toBe(baseline.des!.statistics.risk)
  expect(delta.operands.baselineRunId).not.toEqual(rows[0].runId)
  expect(rows.every((row) => row.inputHash?.length === 64)).toBe(true)
  expect(rows.slice(0, -1).every((row) => !row.pairedBaseline)).toBe(true)
  expect(confirmed.pairedBaseline!.inputHash).toBe(baseline.inputHash)
  expect(confirmed.pairedBaseline!.runId).toBe(delta.operands.baselineRunId)
  expect(confirmed.pairedBaseline!.trace.every((t) => t.runId === delta.operands.baselineRunId)).toBe(true)
  expect((await calculate(confirmed.pairedBaseline!.scenario)).inputHash).toBe(baseline.inputHash)
  expect(delta.operands.baselineRunId).toMatch(new RegExp('^' + baseline.inputHash.slice(0, 12)))
  const criterion = confirmed.trace.find((t) => t.stepId === 'criterion')!
  expect(criterion.dependencies).toEqual(
    expect.arrayContaining(['risk', 'wilson.0', 'wilson.1', 'precision']),
  )
  expect(criterion.operands.upper).toBe(confirmed.ci![1])
  expect(criterion.operands.runs).toBe(planned)
  expect(criterion.operands.source).toBe(risk.source)
  expect(criterion.scope).toContain('confirm')
  expect(criterion.operands.state).toBe(confirmed.assessment)
  expect(s.des.replications).toBe(30)
  s.des.maxRuns = 30
  const capped = await compare([s], risk, grid)
  expect(capped).toHaveLength(3)
  expect(optimum(capped, 'service')).toBeUndefined()
  expect(capped[1].reason).toContain('PILOT_EXCEEDS_RUN_LIMIT')
})

test('criterion dependencies address run maxima, not the selected timeline or time percentile', async () => {
  const s = examples().scenarios[0]
  Object.assign(s.des, { replications: 30, phase: 'pilot' })
  s.des.arrival.kind = 'fixed'
  const c = limit('p95', 300)
  const r = await calculate({ ...s, criterion: c }, 4)
  const t = r.trace.at(-1)!
  expect(t.dependencies).toEqual(['peak.p95', 'p95CI.0', 'p95CI.1'])
  expect(t.rawValue).toBe(r.des!.statistics.peak.p95)
  expect(t.operands.state).toBe('uncertain')
  expect(decision(s, r, { ...c, source: '' })).toBe('insufficient')
  expect(decision(s, r, limit('Lq'))).toBe('unsupported')
  expect(resultMetric(r, limit('Lq')).unit).not.toBe('s')
  const shorter = { ...s, des: { ...s.des, replications: 31 } }
  const [base, alt] = await compare([s, shorter], limit('exceed', 10))
  expect(base.trace.find((t) => t.metricId === 'criterion')!.dependencies).toEqual(['maxExceed'])
  expect(alt.delta).toBeNull()
  expect(alt.percent).toBeNull()
  expect(alt.reason).toContain('INCOMPATIBLE_BASELINE')
})

test('per-lane quick counts cannot be subtracted from a system total or mixed with people', async () => {
  const [a, b, c] = examples().scenarios
  for (const s of [a, b, c]) {
    s.mode = 'quick'
    s.quick.model = 'M/M/c'
    s.quick.c = 2
  }
  b.quick.independent = true
  c.quick.unit = 'person'
  const rows = await compare([a, b, c], limit('Lq', 10))
  expect(rows[0].unit).toBe('veh')
  expect(rows[1].trace.find((t) => t.stepId === 'criterion')!.scope).toContain('per lane')
  expect(rows[2].unit).toBe('person')
  for (const r of rows.slice(1)) {
    expect(r.delta).toBeNull()
    expect(r.percent).toBeNull()
    expect(r.trace.find((t) => t.stepId === 'delta')!.substitution).toBe('N/A')
  }
  const grid = { variable: 'lanes' as const, low: 1, high: 2, increment: 1 }
  const gridRows = await compare([a], limit('Lq', 10), grid)
  expect(gridRows.slice(1).every((r) => r.assessment === 'unsupported')).toBe(true)
  expect(optimum(gridRows, 'lanes')).toBeUndefined()
})

test('lane-specific storage is not displayed as one common threshold and excluded classes block decisions', async () => {
  const s = examples().scenarios[0]
  s.des.laneSpecs = [{ lane: 1, storage: 100, allowed: [] }]
  const [row] = await compare([s], limit('peakM', 2000))
  expect(row.summary.storage).toBeNull()
  expect(row.assessment).toBe('unsupported')
  expect(row.reason).toContain('NO_ELIGIBLE_LANE')
  const rows = await compare([s], limit('peakM', 2000), {
    variable: 'storage',
    low: 25,
    high: 30,
    increment: 5,
  })
  expect(rows[1].reason).toContain('LANE_STORAGE_OVERRIDE')
  expect(rows[1].scenario.criterion.metric).toBe('peakM')
})

test('grid spacing never invents a point above the selected bound', () => {
  expect(gridValues({ variable: 'demand', low: 0, high: 0.29999999999, increment: 0.1 })).toEqual([
    0, 0.1, 0.2,
  ])
  expect(gridValues({ variable: 'service', low: 0.1, high: 0.3, increment: 0.1 })).toEqual([0.1, 0.2, 0.3])
  expect(() =>
    gridValues({ variable: 'storage', low: 100000, high: 100000 + 1e-10, increment: 1e-12 }),
  ).toThrow()
})
