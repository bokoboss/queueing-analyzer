import { expect, test } from 'vitest'
import { desSchema, simulate } from '../src/des'
import { tick } from '../src/des/clock'
import { um } from '../src/des/scheduler'
import { scenario, timeLabel } from '../src/domain'
import { calculate, vary } from '../src/design'
import { periods, guess, sheet } from '../src/import'

test('whole vehicle demand factors round decimal halves upward exactly once', async () => {
  const s = scenario('Scale', true)
  const a = s.des.arrival
  Object.assign(a, { kind: 'fixed', count: 100 })
  expect(vary(s, 'demand', 1.005).des.arrival.count).toBe(101)
  expect(vary(s, 'demand', 1.0049999999999997).des.arrival.count).toBe(100)
  Object.assign(a, { kind: 'platoon', group: 25, cycle: 120, spacing: 2 })
  const scaled = vary(s, 'demand', 1.14)
  expect(scaled.des.arrival.group).toBe(29)
  expect((await calculate(scaled)).des!.metrics.arrivals).toBe(870)
  Object.assign(a, {
    kind: 'profile',
    periods: [{ kind: 'constant', start: 0, end: 3600, value: 50, unit: 'count' }],
  })
  expect((await calculate(vary(s, 'demand', 0.29))).des!.metrics.arrivals).toBe(15)
})

test('equal decimal allocation remainders go to the first gate even with unequal shares', () => {
  const raw = 'start,end,count\n0,3600,125'
  const s = scenario('Gates', true)
  const load = (split: string) => periods(raw, guess(sheet(raw).headers), s, 'constant', 'count', split)
  // 44.5 and 80.5 have the same remainder. Only the first gate receives the spare vehicle.
  expect([...load('A=35.6,B=64.4').groups.values()]).toEqual([45, 80])
  expect([...load('B=64.4,A=35.6').groups.values()]).toEqual([81, 44])
  expect([...load('A=35.59999999999999,B=64.4').groups.values()]).toEqual([44, 81])
})

test('time-grid rounding agrees for imported timestamps, direct service and a loss at a departure', () => {
  const s = scenario('Observed', true)
  const raw = 'arrival,class\n17:00:00,car\n17:00:00.500,car\n17:00:00.5005,car'
  const events = periods(raw, guess(sheet(raw).headers), s, 'observed', 'count')
  const r = simulate(
    desSchema.parse({
      arrival: events.arrival,
      duration: 1.0015,
      lossK: 1,
      service: { kind: 'constant', mean: 0.5005 },
    }),
    'ties',
  )
  expect(events.arrival.times).toEqual([0, 0.5, 0.501])
  expect(timeLabel(s, 0.5005)).toBe('17:00:00.501')
  expect(r.vehicles.map((v) => v.status)).toEqual(['departed', 'rejected', 'departed'])
  expect(r.vehicles.map((v) => v.departure)).toEqual([0.501, null, 1.002])
  expect(r.metrics).toMatchObject({ arrivals: 3, departures: 1, rejected: 1, residual: 1, meanWait: 0 })
})

test('positive and negative decimal ties follow the stated grid rule, including adjacent values', () => {
  for (let i = 0; i < 20000; i++) {
    const t = (i * 10 + 5) / 10000
    if (tick(t) !== i + 1 || tick(-t) !== -i) throw new Error('incorrect half tick at ' + t)
  }
  expect(tick(0.5005 - Number.EPSILON / 2)).toBe(500)
  expect(tick(-1.0035000000000003)).toBe(-1004)
  expect(um(8.0000045)).toBe(8000005)
  expect(um(8.000004499999997)).toBe(8000004)
})

test('deterministic count rows use integer offsets up to the final division', () => {
  const periods = [{ kind: 'constant', start: 0, end: 0.045, value: 10, unit: 'count' }]
  const d = desSchema.parse({
    arrival: { kind: 'profile', periods },
    duration: 0.045,
    service: { kind: 'constant', mean: 0.001 },
  })
  const r = simulate(d, 'offsets')
  expect(r.vehicles.map((v) => v.arrival)).toEqual([
    0, 0.005, 0.009, 0.014, 0.018, 0.023, 0.027, 0.032, 0.036, 0.041,
  ])
})

test('a constant warm-up clock rounds absolute negative half-ticks toward positive infinity', () => {
  // 3,600,000 / 2304 = 1562.5 ms. The first service ends exactly at t=0.
  const d = desSchema.parse({
    arrival: { kind: 'constant', rate: 2304 },
    service: { kind: 'constant', mean: 1.562 },
    warmup: 2,
    duration: 2,
  })
  const r = simulate(d, 'warmup')
  expect(r.vehicles.map((v) => v.arrival)).toEqual([-1.562, 0, 1.563])
  expect(r.metrics).toMatchObject({ initial: 1, arrivals: 2, departures: 2, residual: 1 })
})

test('storage comparisons apply the same decimal micrometre rule as vehicle geometry', () => {
  const d = desSchema.parse({
    arrival: { kind: 'observed', times: [0] },
    service: { kind: 'constant', mean: 8 },
    duration: 60,
    pitch: 8.000005,
    storage: 8.0000045,
  })
  const r = simulate(d, 'storage')
  expect(r.metrics).toMatchObject({ storage: 8.000005, peakM: 8.000005, exceed: 0, peakExcess: 0 })
})
