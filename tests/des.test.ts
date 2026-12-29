import { distributionStep } from '../src/des'
import { readFileSync, existsSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import katex from 'katex'
import { desSchema, exampleDes, percentiles, simulate, snapshotStep, wilson } from '../src/des'
import type { DesInput, DesResult } from '../src/des'
import { sampler, serviceMoments, stream, streams } from '../src/des/random'
import { execute } from '../src/des/engine'
import { summarize } from '../src/des/metrics'

const observed = (times: number[], overrides: Partial<DesInput> = {}) => {
  const base = exampleDes()
  return simulate({ ...base, arrival: { ...base.arrival, kind: 'observed', times }, ...overrides }, 'test')
}
it('uses half-open quarter hours and clips long states across boundaries', () => {
  const g = simulate(exampleDes(), 'periods').metrics
  expect(g.periods.map((p) => p.arrivals)).toEqual([80, 70, 80, 70])
  expect(g.periods.reduce((x, p) => x + p.exceed, 0)).toBe(840)
  const r = observed([0, 900, 1800], {
    duration: 1800.5,
    storage: 0,
    service: { ...exampleDes().service, mean: 900 },
  })
  expect(r.metrics.periods.map((p) => [p.arrivals, p.departures, p.exceed, p.residual])).toEqual([
    [1, 0, 900, 1],
    [1, 1, 900, 1],
    [1, 1, 0.5, 1],
  ])
  const full = observed([0], { duration: 2701, storage: 0, service: { ...exampleDes().service, mean: 2800 } })
  expect(full.metrics.periods.map((p) => p.exceed)).toEqual([900, 900, 900, 1])
  for (const p of r.metrics.periods)
    expect(p.initial + p.arrivals - p.departures - p.rejected).toBe(p.residual)
})
it('traces observed wait bins and strict survival of peak lengths from ledgers', () => {
  const g = simulate(exampleDes(), 'data')
  expect(g.distributions.waits.reduce((n, p) => n + p.count, 0)).toBe(300)
  expect(distributionStep(g, 'wait', 0)).toMatchObject({ rawValue: 30, operands: { start: 0, end: 1 } })
  expect(distributionStep(g, 'risk', 1)).toMatchObject({
    rawValue: 0,
    operands: { x: 48, above: 0, runs: 1 },
  })
  expect(distributionStep(g, 'risk', 0).rawValue).toBe(100)
})
function assertLedger(r: DesResult) {
  for (const row of r.history) {
    expect(row.end).toBeGreaterThanOrEqual(row.time)
    expect(row.q + row.busy).toBe(row.n)
    expect(row.lanes.reduce((n, lane) => n + lane.q, 0)).toBe(row.q)
    expect(row.lanes.filter((l) => l.serving != null)).toHaveLength(row.busy)
    expect(row.upstream).toBeLessThanOrEqual(row.q)
    expect(row.arrivals + r.metrics.initial).toBe(row.n + row.departures + row.rejected)
    if (row.end > row.time) {
      const present = r.vehicles.filter(
        (v) =>
          v.status !== 'rejected' && v.arrival <= row.time && (v.departure == null || v.departure > row.time),
      )
      expect(present).toHaveLength(row.n)
      expect(present.filter((v) => v.start == null || v.start > row.time)).toHaveLength(row.q)
    }
  }
  expect(r.events.every((e, i) => !i || e.time >= r.events[i - 1].time)).toBe(true)
  const ends = new Map<number, number>()
  for (const v of [...r.vehicles].sort((a, b) => (a.start ?? Infinity) - (b.start ?? Infinity))) {
    if (v.start == null) continue
    expect(v.start).toBeGreaterThanOrEqual(v.arrival)
    expect(v.start).toBeGreaterThanOrEqual(ends.get(v.lane!) ?? -Infinity)
    ends.set(v.lane!, v.departure ?? Infinity)
    if (v.departure !== null) {
      const pauses = v.interruptions.reduce((n, i) => n + i.duration, 0)
      expect(v.departure - v.start).toBeCloseTo(v.service! + pauses, 8)
    }
  }
}

describe('Acceptance · deterministic event clocks', () => {
  it('D01 constant D/D/1, departures before arrivals, equivalent demand units', () => {
    const d = exampleDes()
    d.arrival.kind = 'constant'
    const r = simulate(d, 'D01')
    expect(r.metrics).toMatchObject({ arrivals: 300, meanWait: 0, peakN: 1, residual: 0, departures: 300 })
    expect(r.vehicles.every((v, i) => v.arrival === i * 12 && v.wait === 0)).toBe(true)
    d.arrival.kind = 'profile'
    d.arrival.periods = Array.from({ length: 4 }, (_, i) => ({
      start: i * 900,
      end: (i + 1) * 900,
      unit: i % 2 ? 'rate' : 'count',
      kind: 'constant',
      value: i % 2 ? 300 : 75,
    }))
    expect(simulate(d, 'D01').vehicles).toEqual(r.vehicles)
    d.service.mean = 12
    const tie = simulate(d, 'D01')
    expect(tie.metrics).toMatchObject({
      peakN: 1,
      peakQ: 0,
      meanWait: 0,
      departures: 299,
      residual: 1,
      clearance: 0,
    })
    expect(tie.events.filter((e) => e.time === 12).map((e) => e.kind)).toEqual([
      'departure',
      'arrival',
      'start',
    ])
    expect(tie.vehicles.at(-1)?.departure).toBe(3600)
  })

  it('D02 three concurrent arrivals share two service positions', () => {
    const r = observed([0, 0, 0], { lanes: 2, service: exampleDes(10).service })
    expect(r.vehicles.map((v) => v.wait)).toEqual([0, 0, 10])
    expect(r.vehicles.map((v) => v.lane)).toEqual([1, 2, 1])
    expect(r.vehicles.map((v) => v.beforeQ)).toEqual([0, 0, 0])
    expect(r.vehicles.map((v) => v.beforeN)).toEqual([0, 1, 2])
    expect(r.history[0]).toMatchObject({ x: 12, n: 3, q: 1 })
    expect(r.metrics.lanes[2]).toMatchObject({ lane: 0, peakQ: 1, peakM: 12 })
    assertLedger(r)
  })

  for (const [service, meanWait, peakN, peakM, exceed, episodes] of [
    [8, 27, 8, 48, 840, 30],
    [6, 18, 7, 42, 480, 30],
    [4, 9, 6, 36, 60, 30],
    [3, 4.5, 4, 24, 0, 0],
  ]) {
    it('G0' + service + ' · every settlement and every indexed event', () => {
      const r = simulate(exampleDes(service), 'G0' + service)
      expect(r.metrics).toMatchObject({
        arrivals: 300,
        departures: 300,
        residual: 0,
        meanWait,
        peakN,
        peakM,
        exceed,
        episodes,
        censored: 0,
      })
      const a = Array.from({ length: 300 }, (_, i) => Math.floor(i / 10) * 120 + (i % 10) * 2)
      let last = 0
      const departures = a.map((t) => (last = Math.max(t, last) + service))
      const times = [...new Set([...a, ...departures, 3600])].sort((x, y) => x - y)
      const oracle = times.map((t) => [
        t,
        a.filter((v) => v <= t).length - departures.filter((v) => v <= t).length,
      ])
      expect(r.history.map((row) => [row.time, row.n])).toEqual(oracle)
      if (existsSync('QA2/golden.json')) {
        const fixture = JSON.parse(readFileSync('QA2/golden.json', 'utf-8')).find(
          (x: { service_s: number }) => x.service_s === service,
        )
        expect(oracle.filter(([t]) => t < 120)).toEqual(fixture.first_cycle)
      }
      expect(r.vehicles.map((v) => v.departure)).toEqual(departures)
      expect(r.vehicles.map((v) => v.start)).toEqual(departures.map((t) => t - service))
      expect(r.events).toHaveLength(900)
      expect(r.statistics.risk).toBeNull()
      assertLedger(r)
      if (service === 8) {
        expect(r.history.find((x) => x.time === 18)).toMatchObject({
          arrivals: 10,
          departures: 2,
          q: 7,
          busy: 1,
          n: 8,
          x: 48,
          excess: 18,
          overflow: 3,
        })
        expect(r.metrics).toMatchObject({
          peakExcess: 18,
          sumWait: 8100,
          excessVehicleSeconds: 1560,
          peakTime: 18,
        })
        expect(r.intervals).toEqual(
          Array.from({ length: 30 }, (_, i) => ({
            start: i * 120 + 12,
            end: i * 120 + 40,
            duration: 28,
          })),
        )
      }
    })
  }

  it('C02 trace is generated from actual records, has valid equations and no dangling IDs', () => {
    for (const service of [8, 3]) {
      const r = simulate(exampleDes(service), 'trace')
      const byId = new Map(r.trace.map((t) => [t.stepId, t]))
      expect(byId.size).toBe(r.trace.length)
      for (const id of [
        'arrivals',
        'meanWait',
        'peakM',
        'peakQ',
        'peakN',
        'peakExcess',
        'exceed',
        'peakExcessTime',
        'upstreamVehicleSeconds',
        'excessVehicleSeconds',
        'p95',
        'residual',
        'clearance',
        'utilization',
      ] as const) {
        expect(byId.get(id)?.rawValue).toBe(r.metrics[id])
      }
      expect(byId.get('exceedMinutes')?.rawValue).toBe(r.metrics.exceed / 60)
      expect(byId.get('risk')?.rawValue).toBe(r.statistics.risk)
      const snapshot = snapshotStep(
        exampleDes(service),
        r,
        r.history.find((row) => row.time === 18)!,
      )
      expect(snapshot.metricId).toBe('snapshot')
      expect(snapshot.dependencies.every((id) => byId.has(id))).toBe(true)
      expect(snapshot.eventRefs).toContain('History@18s')
      expect(() => katex.renderToString(snapshot.expression, { throwOnError: true })).not.toThrow()
      for (const s of r.trace) {
        expect(s.runId).toBe('trace')
        expect(s.dependencies.every((id) => byId.has(id))).toBe(true)
        expect(() => katex.renderToString(s.expression, { throwOnError: true })).not.toThrow()
      }
      expect(byId.get('peakM')?.rawValue).toBe(service === 8 ? 48 : 24)
      expect(byId.get('exceed')?.rawValue).toBe(service === 8 ? 840 : 0)
      if (service === 8) {
        expect(snapshot.operands).toMatchObject({
          arrivals: 10,
          departures: 2,
          N: 8,
          waiting: 7,
          serving: 1,
          laneExcess: 18,
        })
        expect(snapshot.rawValue).toBe(48)
        expect(byId.get('meanWait')?.substitution).toBe('8100 ÷ 300')
        expect(byId.get('peakState')?.operands).toMatchObject({
          arrivals: 10,
          departures: 2,
          waiting: 7,
          serving: 1,
        })
        expect(byId.get('exceed')?.substitution).toBe('(40 − 12) × 30')
      } else expect(byId.get('exceed')?.substitution).not.toContain('840')
    }
  })
  it('auditable trace equations for all service families and stochastic intervals', () => {
    for (const kind of [
      'constant',
      'exponential',
      'uniform',
      'triangular',
      'gamma',
      'lognormal',
      'empirical',
      'mixture',
    ] as const) {
      const d = exampleDes()
      d.duration = 20
      d.geometry = 'actual'
      d.service.kind = kind
      if (kind === 'mixture') d.service.weights = [95, 4, 1]
      d.replications = 3
      d.phase = 'pilot'
      const r = simulate(d, 'audit')
      for (const s of [...r.trace, snapshotStep(d, r, r.history[1])]) {
        expect(() => katex.renderToString(s.expression, { throwOnError: true })).not.toThrow()
      }
    }
  })
})

describe('Boundary and operating rules', () => {
  it('unions overlapping exceedance intervals across independent lanes and respects equality', () => {
    const r = observed([0, 0, 1, 2], {
      duration: 20,
      storage: 6,
      lanes: 2,
      queue: 'shortest',
      boundaries: [
        { name: 'road', distance: 12 },
        { name: 'sidewalk', distance: 0 },
      ],
    })
    expect(r.metrics.lanes.map((l) => l.exceed)).toEqual([7, 6])
    expect(r.intervals).toEqual([{ start: 1, end: 8, duration: 7 }])
    expect(r.metrics.excessVehicleSeconds).toBe(13)
    expect(r.metrics.boundaries[0].exceed).toBe(0)
    expect(r.metrics.boundaries[1].maxRatio).toBeNull()
    expect(r.metrics.boundaries[1].exceed).toBe(16)
    assertLedger(r)
  })
  it('route on currently known means and respect class permission, including after closure', () => {
    const d = exampleDes()
    d.classes.push({ id: 'bus', length: 11, gap: 2, weight: 1 })
    d.arrival = { ...d.arrival, kind: 'observed', times: [0, 1, 2], classIds: ['bus', 'car', 'bus'] }
    d.lanes = 2
    d.laneSpecs = [
      { lane: 1, allowed: ['car'] },
      { lane: 2, byClass: { bus: exampleDes(20).service } },
    ]
    d.closures = [{ lane: 2, start: 0, end: 10, kind: 'planned' }]
    const r = simulate(d, 'permissions')
    expect(r.vehicles.map((v) => [v.lane, v.start])).toEqual([
      [2, 10],
      [1, 1],
      [2, 30],
    ])
    expect(r.warnings).toContain('CLOSED_LANE_HOLD')
    assertLedger(r)
    const fast = observed([0, 0, 1], {
      lanes: 2,
      queue: 'expected',
      laneSpecs: [{ lane: 1, service: exampleDes(30).service }],
    })
    expect(fast.vehicles.map((v) => v.lane)).toEqual([1, 2, 2])
    const unsupported = observed([1], { laneSpecs: [{ lane: 1, allowed: [] }], queue: 'split' })
    expect(unsupported.metrics.censored).toBe(1)
    expect(unsupported.warnings).toContain('NO_ELIGIBLE_LANE')
  })
  it('closure completion vs pause and resumption, including same-tick departure', () => {
    for (const kind of ['pause', 'planned'] as const) {
      const r = observed([0, 1], { duration: 30, closures: [{ lane: 1, start: 3, end: 12, kind }] })
      expect(r.vehicles.map((v) => v.departure)).toEqual(kind === 'pause' ? [17, 25] : [8, 20])
      expect(r.vehicles[0].interruptions).toEqual(
        kind === 'pause' ? [{ start: 3, end: 12, duration: 9 }] : [],
      )
      expect(r.metrics.lanes[0]).toMatchObject({ working: 16, open: kind === 'pause' ? 21 : 26 })
      assertLedger(r)
    }
    const r = observed([0, 1, 8], { closures: [{ lane: 1, start: 8, end: 12, kind: 'pause' }] })
    expect(r.vehicles.map((v) => v.start)).toEqual([0, 12, 20])
    expect(r.vehicles[0].interruptions).toHaveLength(0)
  })
  it('starting residual service, carry-over from pre-period and right censoring', () => {
    const r = observed([0, 1, 2], {
      initialQueue: 1,
      initial: [{ classId: 'car', lane: 1, remaining: 5 }],
      duration: 10,
      drain: 4,
    })
    expect(r.metrics).toMatchObject({
      initial: 2,
      residual: 4,
      residualQ: 3,
      censored: 3,
      meanWait: null,
      clearance: null,
    })
    expect(r.vehicles[0]).toMatchObject({ service: 5, departure: 5, wait: null, total: null })
    assertLedger(r)
    const warm = observed([-4, 0, 1], { warmup: 10, duration: 2 })
    expect(warm.metrics).toMatchObject({
      initial: 1,
      arrivals: 2,
      residual: 3,
      peakN: 3,
      meanWait: 7.5,
      clearance: 18,
    })
    expect(warm.metrics.meanQ).toBe(1.5)
  })
  it('distinguishes an explicit loss model from a virtual queue', () => {
    const all = observed([0, 0, 0, 0], { storage: 6 })
    const loss = observed([0, 0, 0, 0], { storage: 6, lossK: 2 })
    expect(all.metrics).toMatchObject({ rejected: 0, departures: 4, peakUpstream: 3 })
    expect(loss.metrics).toMatchObject({ rejected: 2, departures: 2, peakUpstream: 1, meanWait: 4 })
    expect(loss.vehicles[2]).toMatchObject({ status: 'rejected', start: null, queueEntry: null })
    assertLedger(loss)
  })
  it('keeps class-specific physical lengths, n−1 gaps, overhang and reserve distinct from pitch', () => {
    const d = exampleDes()
    d.classes.push({ id: 'bus', length: 11, gap: 2, weight: 1 })
    d.arrival = { ...d.arrival, kind: 'observed', times: [0, 0, 0], classIds: ['car', 'bus', 'car'] }
    d.geometry = 'actual'
    d.overhang = 1
    d.storage = 19
    d.reserve = 2
    const r = simulate(d, 'physical')
    expect(r.history[0]).toMatchObject({ n: 3, x: 23, waitingLength: 17, overflow: 1, upstream: 1 })
    expect(r.history[1]).toMatchObject({ n: 2, x: 16, waitingLength: 5, overflow: 0 })
    expect(r.metrics).toMatchObject({ peakM: 23, storage: 17, peakExcess: 6, exceed: 8 })
    d.geometry = 'pitch'
    expect(simulate(d, 'pitch').metrics.peakM).toBe(18)
  })
  it('uses fixed period counts once and carries queues through breaks in demand', () => {
    const d = exampleDes()
    d.duration = 60
    d.arrival.kind = 'profile'
    d.arrival.periods = [
      { start: 0, end: 10, value: 10, unit: 'count', kind: 'constant' },
      { start: 10, end: 40, value: 0, unit: 'rate', kind: 'poisson' },
      { start: 40, end: 60, value: 2, unit: 'count', kind: 'fixed' },
    ]
    const r = simulate(d, 'profile')
    expect(r.metrics.arrivals).toBe(12)
    expect(r.vehicles[10].start).toBe(80)
    expect(r.metrics.clearance).toBe(36)
    expect(r.metrics.censored).toBe(0)
    assertLedger(r)
    const g = exampleDes()
    g.arrival.periods = [80, 70, 80, 70].map((value, i) => ({
      start: i * 900,
      end: (i + 1) * 900,
      unit: 'count',
      value,
      kind: 'constant',
    }))
    expect(simulate(g, 'locked').metrics.exceed).toBe(840)
    g.arrival.periods[0].value = 75
    expect(desSchema.safeParse(g).success).toBe(false)
  })
  it('zero demand has no wait population, includes time zero in percentiles and counts single starts', () => {
    const empty = observed([])
    expect(empty.metrics).toMatchObject({
      peakM: 0,
      emptyFraction: 1,
      meanWait: null,
      meanTotal: null,
      wait: null,
    })
    expect(empty.metrics.timeX).toEqual({ p50: 0, p85: 0, p95: 0, p99: 0 })
    const r = observed([0], { duration: 160 })
    expect(r.metrics.timeX).toMatchObject({ p95: 0, p99: 6 })
    expect(r.metrics.arrivalX?.p99).toBe(0)
    expect(r.metrics.wait?.p50).toBe(0)
    expect(
      percentiles([
        [10, 95],
        [20, 4],
        [30, 1],
      ]),
    ).toMatchObject({ p95: 10, p99: 20 })
  })
  it('rejects malformed time, weights, durations, geometry and overlapping lane changes', () => {
    const d = exampleDes()
    for (const override of [
      { lanes: 1.5 },
      { storage: -5 },
      { storage: 1, reserve: 2 },
      { duration: 0 },
      { replications: 0 },
      { arrival: { kind: 'observed', times: [2, 1] } },
      { arrival: { kind: 'observed', times: [3600] } },
      { arrival: { kind: 'platoon', group: 12, spacing: 10, cycle: 100 } },
      { service: { kind: 'mixture', weights: [1] } },
      { service: { kind: 'triangular', mode: 20 } },
      { service: { kind: 'gamma', sd: 0 } },
      { service: { kind: 'uniform', min: 5, max: -1 } },
      {
        closures: [
          { lane: 1, start: 0, end: 2, kind: 'planned' },
          { lane: 1, start: 1, end: 3, kind: 'pause' },
        ],
      },
      {
        arrival: {
          kind: 'profile',
          periods: [{ start: 10, end: 3600, value: 300, kind: 'constant', unit: 'rate' }],
        },
      },
    ])
      expect(desSchema.safeParse({ ...d, ...override }).success).toBe(false)
  })
})

describe('Replication, distributions and independent random streams', () => {
  it('seed replay, selection and scheduling order leave all replication summaries unchanged', () => {
    const d = exampleDes()
    d.arrival.kind = 'fixed'
    d.service.kind = 'exponential'
    d.replications = 8
    const r = simulate(d, 'A', 4)
    const again = simulate(d, 'A', 4)
    expect(again).toEqual(r)
    const another = simulate(d, 'A', 2)
    expect(another.summaries).toEqual(r.summaries)
    expect(another.statistics).toEqual(r.statistics)
    expect(another.vehicles[0].arrival).not.toBe(r.vehicles[0].arrival)
    expect(r.statistics.wilson?.[1]).toBeGreaterThanOrEqual(r.statistics.risk!)
    const shuffled = [2, 6, 5, 8, 1, 7, 3, 4].map(
      (id) => summarize(d, execute(d, 'B', id, false), false).summary,
    )
    expect(shuffled.sort((a, b) => a.replication - b.replication)).toEqual(r.summaries)
    d.lanes = 2
    d.queue = 'split'
    const paired = simulate(d, 'A', 4)
    expect(paired.vehicles.map((v) => [v.arrival, v.service])).toEqual(
      r.vehicles.map((v) => [v.arrival, v.service]),
    )
    d.phase = 'pilot'
    const pilot = simulate(d, 'A', 4)
    expect(pilot.statistics.suggestedRuns).toBeGreaterThanOrEqual(d.minRuns)
    expect(pilot.metrics.seed).not.toBe(r.metrics.seed)
    expect(wilson(0, 10)[0]).toBe(0)
    expect(wilson(10, 10)[1]).toBe(1)
    expect(wilson(5, 10)[0]).toBeCloseTo(0.236593090512564, 12)
    expect(() => simulate(d, 'A', 9)).toThrow('REPLICATION_INDEX')
  })
  it('samples only positive service values and reproduces moments with bounded sampling error', () => {
    const base = exampleDes().service
    const lpr = { ...base, kind: 'mixture' as const, values: [4, 12, 60], weights: [95, 4, 1] }
    expect(serviceMoments(lpr).mean).toBe(4.88)
    const { components: _components, ...part } = base
    const mixed = {
      ...lpr,
      weights: [1, 3],
      components: [
        { ...part, kind: 'constant' as const, mean: 6 },
        { ...part, kind: 'exponential' as const, mean: 10 },
      ],
    }
    expect(serviceMoments(mixed).mean).toBe(9)
    for (const s of [
      base,
      ...(['exponential', 'uniform', 'triangular', 'lognormal', 'gamma', 'empirical'] as const).map(
        (kind) => ({ ...base, kind }),
      ),
      { ...base, kind: 'gamma' as const, sd: 12 },
      lpr,
      mixed,
    ]) {
      const rng = stream(20261229, streams.service)
      const draw = sampler(s)
      const m = serviceMoments(s)
      const n = 50000
      const samples = Array.from({ length: n }, () => draw(rng))
      expect(samples.every((x) => x > 0 && Number.isFinite(x))).toBe(true)
      const mean = samples.reduce((s, x) => s + x, 0) / n
      const sd = Math.sqrt(samples.reduce((s, x) => s + (x - mean) ** 2, 0) / n)
      expect(Math.abs(mean - m.mean)).toBeLessThanOrEqual((5 * m.sd) / Math.sqrt(n))
      expect(Math.abs(sd - m.sd)).toBeLessThanOrEqual(0.08 * m.sd)
    }
  })
})
