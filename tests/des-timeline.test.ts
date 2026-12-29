import { expect, test } from 'vitest'
import { desSchema, simulate } from '../src/des'

// This reference processes one second at a time. All test instants and headways
// are integers, so counting samples gives the exact integrals over [0, 30).
// It does not use the event agenda, random streams or ledger summaries.
type Closure = 'planned' | 'pause' | 'none'
function reference(times: number[], lanes: number, limit: number, closure: Closure, drain: number) {
  const vehicles = times.map((arrival) => ({
    arrival,
    start: null as number | null,
    departure: null as number | null,
    rejected: false,
  }))
  const waiting: typeof vehicles = []
  const active = Array.from({ length: lanes }, (_, index) => ({
    duration: 3 + index,
    remaining: 0,
    vehicle: null as (typeof vehicles)[number] | null,
  }))
  const occupancy = () => waiting.length + active.filter((a) => a.vehicle).length
  const states = []
  let initial = 0
  for (let t = -3; t <= 30 + drain; t++) {
    if (t === 0) initial = occupancy()
    const closed = closure !== 'none' && t >= 3 && t < 10
    for (const server of active) {
      if (server.vehicle && server.remaining === 0) {
        server.vehicle.departure = t
        server.vehicle = null
      }
    }
    for (const v of vehicles) {
      if (v.arrival !== t) continue
      if (limit && occupancy() >= limit) v.rejected = true
      else waiting.push(v)
    }
    for (const [index, server] of active.entries()) {
      if (index === 0 && closed && (closure === 'pause' || !server.vehicle)) continue
      if (!server.vehicle && waiting.length) {
        server.vehicle = waiting.shift()!
        server.vehicle.start = t
        server.remaining = server.duration
      }
      if (server.vehicle) server.remaining--
    }
    if (t >= 0 && t < 30) {
      // With one pitch downstream of the split and a single shared line,
      // q waiting vehicles occupy (q+1) pitches whenever a service is active.
      const q = waiting.length
      const n = occupancy()
      const x = n === 0 ? 0 : (q + Number(lanes > 1 || n > q)) * 6
      states.push({ n, q, x })
    }
  }
  return { vehicles, states, initial }
}

test('432 exact timelines for shared gates with warm-up, losses, closures and different follow-up lengths', () => {
  let cases = 0
  for (const lanes of [1, 2, 3]) {
    for (const lossK of [0, lanes, lanes + 2]) {
      for (const kind of ['none', 'planned', 'pause'] as const) {
        for (const drain of [0, 120]) {
          for (let pattern = 0; pattern < 8; pattern++) {
            const times = [-3, -1, 0, 0, 3, 4, 9, 10, 10, 27, 29]
            for (let t = -3; t < 30; t++) if ((7 * t + 32) % 11 < pattern) times.push(t)
            times.sort((a, b) => a - b)
            const expected = reference(times, lanes, lossK, kind, drain)
            const d = desSchema.parse({
              arrival: { kind: 'observed', times },
              service: { kind: 'constant', mean: 3 },
              duration: 30,
              warmup: 3,
              drain,
              lanes,
              lossK,
              splitDistance: 6,
              pitch: 6,
              storage: 18,
              laneSpecs: Array.from({ length: lanes }, (_, i) => ({
                lane: i + 1,
                service: { kind: 'constant', mean: 3 + i },
              })),
              closures: kind === 'none' ? [] : [{ kind, lane: 1, start: 3, end: 10 }],
            })
            const label = [lanes, lossK, kind, drain, pattern].join('/')
            const r = simulate(d, label)
            const states = expected.states.map((_, t) => {
              const row = r.history.find((h) => h.time <= t && t < h.end)!
              return { n: row.n, q: row.q, x: row.x }
            })
            expect(states, label).toEqual(expected.states)
            expect(
              r.vehicles.map((v) => ({
                arrival: v.arrival,
                start: v.start,
                departure: v.departure,
                rejected: v.status === 'rejected',
              })),
              label,
            ).toEqual(expected.vehicles)
            const admitted = expected.vehicles.filter((v) => v.arrival >= 0 && !v.rejected)
            const waits = admitted.map((v) => (v.start == null ? null : v.start - v.arrival))
            const sum = waits.reduce<number>((a, b) => a + (b ?? 0), 0)
            expect(r.metrics, label).toMatchObject({
              initial: expected.initial,
              residual: expected.states.at(-1)!.n,
              exceed: expected.states.filter((s) => s.x > 18).length,
              meanQ: expected.states.reduce((a, b) => a + b.q, 0) / 30,
              peakM: Math.max(...expected.states.map((s) => s.x)),
              sumWait: sum,
              meanWait: waits.length && !waits.includes(null) ? sum / waits.length : null,
            })
            cases++
          }
        }
      }
    }
  }
  expect(cases).toBe(432)
}, 30000)
