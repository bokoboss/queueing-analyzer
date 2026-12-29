import { expect, it } from 'vitest'
import { desSchema, exampleDes, simulate, wilson } from '../src/des'
import type { DesInput } from '../src/des'

it('fixed-count and constant schedules preserve the measurement anchor while warming up', () => {
  const d = exampleDes()
  d.duration = 120
  d.arrival.kind = 'fixed'
  d.arrival.count = 60
  const baseline = simulate(d, 'fixed')
  d.warmup = 20
  const warm = simulate(d, 'warm')
  expect(warm.metrics.arrivals).toBe(60)
  expect(warm.vehicles).toHaveLength(70)
  expect(warm.vehicles.slice(10).map((v) => v.arrival)).toEqual(baseline.vehicles.map((v) => v.arrival))
  d.arrival.kind = 'constant'
  const dd = simulate(d, 'dd')
  expect(dd.vehicles.slice(0, 3).map((v) => v.arrival)).toEqual([-12, 0, 12])
  expect(dd.metrics.arrivals).toBe(10)
  d.arrival.kind = 'platoon'
  d.arrival.offset = 110
  const groups = simulate(d, 'platoons')
  expect(groups.vehicles.slice(0, 6).map((v) => v.arrival)).toEqual([-10, -8, -6, -4, -2, 0])
  expect(groups.metrics.arrivals).toBe(10)
  d.arrival.offset = 120
  expect(desSchema.safeParse(d).success).toBe(false)
  d.warmup = 0
  d.arrival.offset = 604800
  d.arrival.cycle = 0.001
  d.arrival.spacing = 0
  expect(simulate(d, 'late').metrics.arrivals).toBe(0)
})

it('handles outages on the first tick, back-to-back intervals and censoring inside a pause', () => {
  const d = exampleDes()
  d.duration = 3
  d.drain = 1
  d.initial = [{ classId: 'car', lane: 1, remaining: 5 }]
  d.closures = [
    { lane: 1, start: 0, end: 2, kind: 'pause' },
    { lane: 1, start: 2, end: 5, kind: 'pause' },
    { lane: 1, start: 8, end: 15, kind: 'pause' },
  ]
  const short = simulate(d, 'short')
  expect(short.vehicles[0].status).toBe('paused')
  expect(short.vehicles[0].interruptions).toEqual([
    { start: 0, end: 2, duration: 2 },
    { start: 2, end: 4, duration: 2 },
  ])
  expect(short.metrics).toMatchObject({
    initial: 1,
    utilization: null,
    censored: 3,
    residual: 3,
    meanWait: null,
  })
  d.drain = 60
  const long = simulate(d, 'long')
  expect(long.vehicles.map((v) => v.departure)).toEqual([17, 25, 33])
  expect(long.metrics).toMatchObject({ censored: 0, meanWait: 20, clearance: 30 })
})

it('long simultaneous queue and strictly separated classes use all 64 permission bits', () => {
  const d = exampleDes()
  d.lanes = 64
  d.duration = 1
  d.drain = 0
  d.arrival.kind = 'observed'
  d.arrival.times = Array.from({ length: 10000 }, () => 0)
  d.arrival.classIds = d.arrival.times.map((_, i) => (i < 9999 ? 'car' : 'truck'))
  d.classes.push({ id: 'truck', weight: 1, length: 12, gap: 2 })
  d.laneSpecs = Array.from({ length: 64 }, (_, i) => ({
    lane: i + 1,
    allowed: i === 63 ? ['truck'] : ['car'],
  }))
  const r = simulate(d, 'long')
  expect(r.vehicles.at(-1)).toMatchObject({ lane: 64, start: 0 })
  expect(r.metrics).toMatchObject({
    peakN: 10000,
    peakQ: 9936,
    peakM: 6 + 9936 * 6,
    peakUpstream: 9932,
    censored: 10000,
    residual: 10000,
    meanWait: null,
    excessVehicleSeconds: 9932,
  })
  expect(r.history[0].lanes).toHaveLength(65)
})

it('overrun differs from longest path with different limits and includes active vehicles separately', () => {
  const d = exampleDes()
  d.duration = 20
  d.arrival.kind = 'observed'
  d.arrival.times = [0, 10, 11, 12]
  d.arrival.classIds = ['bus', 'car', 'car', 'car']
  d.classes.push({ id: 'bus', length: 15, gap: 2, weight: 1 })
  d.queue = 'shortest'
  d.lanes = 2
  d.geometry = 'actual'
  d.laneSpecs = [
    { lane: 1, storage: 0, allowed: ['bus'] },
    { lane: 2, storage: 30, allowed: ['car'] },
  ]
  const r = simulate(d, 'different')
  expect(r.metrics).toMatchObject({
    peakTime: 12,
    peakM: 17,
    peakExcessTime: 0,
    peakExcess: 15,
    upstreamVehicleSeconds: 0,
    excessVehicleSeconds: 8,
  })
  expect(r.metrics.spill.maxRatio).toBeNull()
  expect(r.history[0]).toMatchObject({ busy: 1, q: 0, overflow: 1, upstream: 0 })
  expect(r.metrics.lanes[0].maxRatio).toBeNull()
})

it('risk precision is bounded, independent of elapsed time, and defaults remain valid', () => {
  const d = exampleDes()
  d.arrival.kind = 'poisson'
  d.arrival.rate = 0
  d.replications = 4
  expect(simulate(d, 'empty').statistics).toMatchObject({ random: false, risk: null })
  d.arrival.kind = 'observed'
  d.arrival.times = [0, 1]
  d.service.kind = 'gamma'
  d.classes[0].service = exampleDes(2).service
  expect(simulate(d, 'constant-class').statistics.random).toBe(false)
  d.classes[0].service = undefined
  d.phase = 'pilot'
  d.storage = 10000
  d.precision = 1e-6
  d.replications = 100
  const r = simulate(d, 'rare')
  expect(r.statistics.risk).toBe(0)
  expect(r.statistics.precision).toBeCloseTo(wilson(0, 100)[1] / 2, 12)
  expect(r.statistics.precision).toBeGreaterThan(d.precision)
  expect(r.warnings).toContain('PILOT_EXCEEDS_RUN_LIMIT')
  expect(r.warnings).toContain('RISK_PRECISION_UNMET')
  expect(r.warnings).toContain('PILOT_ONLY')
  expect(JSON.stringify(r.statistics)).not.toContain('Infinity')
})

it('invalid near-zero and excessive parameters fail before building schedules', () => {
  const d = exampleDes()
  for (const patch of [
    { precision: 1e-300 },
    { pitch: 1e-12 },
    { duration: 0.00001 },
    { geometry: 'actual', overhang: 4.99999999 },
    {
      arrival: {
        kind: 'platoon',
        cycle: 0,
        spacing: 0,
        periods: [{ kind: 'constant', start: 0, end: 3600, unit: 'count', value: 0 }],
      },
    },
    { arrival: { kind: 'platoon', cycle: 0.001, spacing: 0 } },
    { warmup: 604800, duration: 0.001, arrival: { kind: 'fixed', count: 1 } },
    { duration: 604800, arrival: { kind: 'constant', rate: 1000000 } },
  ])
    expect(desSchema.safeParse({ ...d, ...patch }).success).toBe(false)
})

it('vehicle-ledger reconstruction matches per-lane geometry at every shared and split event', () => {
  for (const queue of ['shared', 'split', 'shortest', 'expected'] as const) {
    const d: DesInput = exampleDes()
    d.queue = queue
    d.duration = 240
    d.service.kind = 'gamma'
    d.lanes = 3
    d.geometry = 'actual'
    d.arrival.kind = 'fixed'
    d.arrival.count = 100
    d.overhang = 0.15
    d.reserve = 0.5
    d.splitDistance = 16
    d.classes.push({ id: 'bus', length: 12.32, gap: 1.24, weight: 0.4 })
    d.laneSpecs = [
      { lane: 1, allowed: ['car'], storage: 15.25 },
      { lane: 2, storage: 32.67 },
    ]
    d.closures = [
      { lane: 1, start: 20, end: 30, kind: 'pause' },
      { lane: 2, start: 30, end: 40, kind: 'planned' },
      { lane: 3, start: 28, end: 52, kind: 'pause' },
    ]
    const r = simulate(d, 'rebuild')
    for (const row of r.history) {
      const active = r.vehicles.filter(
        (v) => v.arrival <= row.time && (v.departure == null || v.departure > row.time),
      )
      for (const lane of row.lanes) {
        const cars = active
          .filter((v) => {
            const waiting = v.start == null || v.start > row.time
            return lane.lane === (queue === 'shared' && waiting ? 0 : v.lane)
          })
          .sort((a, b) => Number(b.id === lane.serving) - Number(a.id === lane.serving))
        let x = !cars.length ? 0 : lane.lane === 0 ? d.splitDistance : -d.overhang
        let outside = 0
        for (let i = 0; i < cars.length; i++) {
          x += cars[i].length + (i ? cars[i].gap : 0)
          if (x - lane.storage > 1e-9) outside++
        }
        expect(x).toBeCloseTo(lane.x, 9)
        expect(outside).toBe(lane.overflow)
      }
    }
  }
})
