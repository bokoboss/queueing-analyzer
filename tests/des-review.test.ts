import { expect, it } from 'vitest'
import { desSchema, exampleDes, simulate, snapshotStep } from '../src/des'

function run(patch: Record<string, unknown>) {
  return simulate(desSchema.parse({ ...exampleDes(), duration: 60, ...patch }), 'review')
}

function rate(start: number, end: number, value: number) {
  return { kind: 'constant', unit: 'rate', start, end, value }
}

it('traces the eligible class mix and overrides independently of the realized cohort', () => {
  const r = run({
    arrival: { kind: 'observed', times: [0], classIds: ['bus'] },
    classes: [
      { id: 'car', length: 5, gap: 1, weight: 3 },
      { id: 'bus', length: 12, gap: 2, weight: 1, service: { kind: 'constant', mean: 20 } },
    ],
    lanes: 2,
    laneSpecs: [
      { lane: 1, service: { kind: 'constant', mean: 6 }, byClass: { bus: { kind: 'constant', mean: 12 } } },
      { lane: 2, allowed: ['bus'] },
    ],
  })
  // Lane 1 uses 3:1 over 6 and 12 seconds, lane 2 only 20 second services.
  expect(r.metrics.capacity).toBe(480 + 180)
  expect(r.metrics.intensity).toBe(60 / 660)
  expect(r.vehicles[0].service).toBe(12)
  const lane = r.trace.find((t) => t.metricId === 'lane.1.capacity')!
  expect(lane.substitution).toBe('3600 × (3 + 1) ÷ (3 × 6 + 1 × 12)')
  expect(lane.dependencies).toEqual([])
  expect(JSON.parse(String(lane.operands.eligibleClasses))).toMatchObject([
    { classId: 'car', mean: 6, source: 'lane' },
    { classId: 'bus', mean: 12, source: 'lane.byClass' },
  ])
})

it('keeps the measurement cohort distinct from boundary departures, initial occupancy and loss', () => {
  const r = run({
    duration: 10,
    drain: 10,
    warmup: 2,
    lossK: 2,
    storage: 6,
    arrival: { kind: 'observed', times: [-2, 0, 0, 8] },
    service: { kind: 'constant', mean: 6 },
  })
  // At 0, one admitted waits until 4 and the next is rejected. The service
  // completion at 10 belongs to follow-up. The final admission leaves at 16.
  expect(r.metrics).toMatchObject({
    initial: 1,
    arrivals: 3,
    rejected: 1,
    departures: 1,
    residual: 2,
    residualQ: 1,
    throughput: 360,
    clearance: 6,
    censored: 0,
    meanWait: 3,
    meanTotal: 9,
    exceed: 6,
    meanQ: 0.6,
    timeQ: { p50: 1, p95: 1 },
    arrivalQ: { p50: 0, p95: 1 },
    wait: { p50: 2, p95: 4 },
  })
  expect(r.intervals).toEqual([
    { start: 0, end: 4, duration: 4 },
    { start: 8, end: 10, duration: 2 },
  ])
  expect(r.metrics.lanes[0].departures).toBe(1)
})

it('reports deterministic occurrence when no random input can be drawn', () => {
  const assigned = {
    arrival: { kind: 'observed', times: [] },
    queue: 'split',
    lanes: 2,
    initial: [{ classId: 'car', lane: 1 }],
    laneSpecs: [{ lane: 2, service: { kind: 'gamma' } }],
  }
  const gap = {
    duration: 10,
    warmup: 1,
    arrival: { kind: 'platoon', offset: 20, group: 1 },
    service: { kind: 'exponential' },
  }
  const point = {
    arrival: { kind: 'observed', times: [0] },
    service: { kind: 'empirical', values: [0.1, 0.1, 0.1] },
  }
  for (const patch of [assigned, gap, point]) {
    const r = run({ ...patch, replications: 3 })
    expect(r.statistics).toMatchObject({ random: false, risk: null, wilson: null, p95CI: null })
    expect(r.warnings).not.toContain('RISK_PRECISION_UNMET')
  }
  expect(run({ ...assigned, initial: [{ classId: 'car', lane: 2 }] }).statistics.random).toBe(true)
  expect(run({ ...gap, warmup: 101 }).statistics.random).toBe(true)
  expect(run({ ...point, service: { kind: 'empirical', values: [0.1, 0.2] } }).statistics.random).toBe(true)
})

it('subdivision of constant-rate demand does not add an arrival at each profile boundary', () => {
  for (const value of [60, 120, 360, 366, 1200, 1800]) {
    const periods = Array.from({ length: 60 }, (_, i) => rate(i, i + 1, value))
    const profile = run({ arrival: { kind: 'profile', periods } })
    const direct = run({ arrival: { kind: 'constant', rate: value } })
    expect(profile.vehicles).toEqual(direct.vehicles)
    expect(profile.metrics).toEqual(direct.metrics)
  }
  const periods = Array.from({ length: 81 }, (_, i) => rate(i, i + 1, 3600 / 81))
  expect(run({ duration: 81, arrival: { kind: 'profile', periods } }).metrics.arrivals).toBe(1)
})

it('variable rates integrate over silent intervals and an explicit count row starts its own schedule', () => {
  // 0.25, 0 and 1.5 vehicles. Crossings are t=0 and t=25 + 0.75/0.1 seconds.
  const periods = [
    rate(0, 15, 60),
    rate(15, 25, 0),
    rate(25, 40, 360),
    { kind: 'constant', unit: 'count', start: 40, end: 50, value: 2 },
    rate(50, 60, 60),
  ]
  const r = run({ arrival: { kind: 'profile', periods } })
  expect(r.vehicles.map((v) => v.arrival)).toEqual([0, 32.5, 40, 45, 50])
  expect(r.metrics).toMatchObject({ arrivals: 5, departures: 4, residual: 1, clearance: 4.5 })
})

it('uses known remaining work for an initial service rather than a new service mean', () => {
  const r = run({
    arrival: { kind: 'observed', times: [0] },
    initial: [
      { classId: 'car', lane: 1, remaining: 1 },
      { classId: 'car', lane: 2, remaining: 6 },
    ],
    queue: 'expected',
    lanes: 2,
    laneSpecs: [{ lane: 1, service: { kind: 'constant', mean: 10 } }],
  })
  expect(r.vehicles.at(-1)).toMatchObject({ lane: 1, wait: 1, start: 1, departure: 11 })
  expect(r.metrics).toMatchObject({
    capacity: 810,
    initial: 2,
    arrivals: 1,
    departures: 3,
    meanWait: 1,
    meanTotal: 11,
  })
})

it('routes on elapsed deterministic work and known pauses without consulting a random service draw', () => {
  const d = {
    arrival: { kind: 'observed', times: [0, 3, 9] },
    queue: 'expected',
    lanes: 2,
    laneSpecs: [{ lane: 1, service: { kind: 'constant', mean: 10 } }],
  }
  // First lane finishes at 10, second at 11. A 2 s pause reverses the choice.
  expect(run(d).vehicles.at(-1)).toMatchObject({ lane: 1, wait: 1 })
  const paused = run({ ...d, closures: [{ lane: 1, kind: 'pause', start: 4, end: 6 }] })
  expect(paused.vehicles.at(-1)).toMatchObject({ lane: 2, wait: 2 })
  const stochastic = {
    ...d,
    arrival: { kind: 'observed', times: [0, 0, 0] },
    service: { kind: 'exponential', mean: 8 },
  }
  const runs = Array.from({ length: 20 }, (_, seed) => run({ ...stochastic, seed }))
  expect(runs.some((r) => r.vehicles[1].service! > 10)).toBe(true)
  for (const r of runs) expect(r.vehicles.at(-1)?.lane).toBe(2)
})

it('keeps unassignable vehicles in path totals without borrowing earlier spill from the active lane', () => {
  const r = run({
    duration: 10,
    queue: 'shortest',
    storage: 5,
    lanes: 1,
    arrival: { kind: 'observed', times: [0, 0, 5], classIds: ['car', 'car', 'bus'] },
    classes: [
      { id: 'car', length: 5, gap: 1, weight: 1 },
      { id: 'bus', length: 12, gap: 2, weight: 1 },
    ],
    laneSpecs: [{ lane: 1, allowed: ['car'] }],
  })
  expect(r.metrics).toMatchObject({
    meanQ: 1.3,
    peakQ: 2,
    meanWait: null,
    censored: 1,
    sampleSize: 2,
    exceed: 10,
  })
  expect(r.metrics.lanes[0]).toMatchObject({ lane: 1, meanQ: 0.8, peakQ: 1 })
  expect(r.metrics.lanes[1]).toMatchObject({
    lane: 0,
    name: 'Unassigned',
    meanQ: 0.5,
    peakQ: 1,
    peakM: 6,
    exceed: 5,
    first: 5,
  })
  expect(r.trace.find((t) => t.metricId === 'lane.0.meanQ')).toMatchObject({
    rawValue: 0.5,
    substitution: '5 ÷ 10',
  })
  expect(r.metrics.lanes.reduce((n, l) => n + l.meanQ, 0)).toBe(r.metrics.meanQ)
  expect(r.warnings).toContain('NO_ELIGIBLE_LANE')
})

it('substitution reproduces the applied micrometre grid at exact storage equality', () => {
  const d = desSchema.parse({
    ...exampleDes(),
    duration: 5,
    arrival: { kind: 'observed', times: [0, 0] },
    storage: 10.50000049,
    reserve: 0.0000004,
    geometry: 'actual',
    overhang: 0.5000004,
    classes: [{ id: 'car', length: 5.00000045, gap: 1.0000004, weight: 1 }],
  })
  const r = simulate(d, 'review')
  expect(r.metrics).toMatchObject({ peakM: 10.5, storage: 10.5, exceed: 0 })
  expect(snapshotStep(d, r, r.history[0]).operands).toMatchObject({ lengths: 10, gaps: 1, offset: -0.5 })
  expect(r.trace.find((t) => t.metricId === 'storage')?.operands).toMatchObject({ storage: 10.5, reserve: 0 })
  d.geometry = 'pitch'
  d.pitch = 5.2500004
  expect(simulate(d, 'review').trace.find((t) => t.metricId === 'peakM')?.operands).toMatchObject({
    pitch: 5.25,
    laneCount: 2,
  })
})
