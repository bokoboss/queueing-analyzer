import { test, expect } from 'vitest'
import {
  examples,
  metrics,
  noCriterion,
  parseProject,
  projectSchema,
  timeLabel,
  type Criterion,
} from '../src/domain'
import { assess, calculate, compare, decision, gridValues, optimum, vary } from '../src/design'
import { sheet, guess, periods } from '../src/import'
import { readFileSync, existsSync } from 'node:fs'
import { desSchema } from '../src/des'
const c: Criterion = {
  ...noCriterion,
  metric: 'exceed',
  source: 'Synthetic limit',
  unit: metrics.exceed[0],
  population: metrics.exceed[1],
}
test('R5 grid exhausts values, picks the largest tested passing time, keeps failures', async () => {
  const s = examples().scenarios[0]
  const rows = await compare([s], c, { variable: 'service', low: 3, high: 8, increment: 1 })
  expect(rows).toHaveLength(7)
  expect(optimum(rows, 'service')?.testValue).toBe(3)
  expect(rows.filter((r) => r.assessment === 'exceeds')).toHaveLength(6)
  expect(rows[1].delta).toBe(-840)
  expect(rows[1].percent).toBe(-100)
  expect(rows[1].trace.find((a) => a.stepId === 'delta')?.rawValue).toBe(-840)
  expect(optimum(rows.slice(2), 'service')).toBeUndefined()
  expect(
    optimum(await compare([s], c, { variable: 'storage', low: 46, high: 49, increment: 1 }), 'storage')
      ?.testValue,
  ).toBe(48)
  expect(gridValues({ variable: 'storage', low: 0, high: 0.3, increment: 0.1 })).toEqual([0, 0.1, 0.2, 0.3])
  expect(() => gridValues({ variable: 'storage', low: 0, high: 5, increment: 0 })).toThrow()
  const noBase = await compare(examples().scenarios.reverse(), c)
  expect(noBase.every((r) => r.percent === null)).toBe(true)
  expect(
    (await compare([s], c, { variable: 'lanes', low: 0, high: 2, increment: 1 })).map((r) => r.assessment),
  ).toEqual(['exceeds', 'unsupported', 'exceeds', 'pass'])
  expect(vary(s, 'demand', 0.8).des.arrival.group).toBe(8)
  expect(s.des.arrival.group).toBe(10)
})
test('R5 intervals and scope guard', async () => {
  const risk: Criterion = {
    ...c,
    metric: 'risk',
    threshold: 0.1,
    population: metrics.risk[1],
    unit: 'fraction',
  }
  expect(assess(noCriterion, 0)).toBe('unrated')
  expect(assess(risk, 0.09, [0.05, 0.13])).toBe('uncertain')
  expect(assess(risk, 0.07, [0.04, 0.1])).toBe('pass')
  expect(assess({ ...risk, operator: '<' }, 0.07, [0.04, 0.1])).toBe('uncertain')
  expect(assess({ ...risk, source: '' }, 0.1)).toBe('insufficient')
  expect(assess(risk, 0.2, [0.15, 0.28])).toBe('exceeds')
  const s = examples().scenarios[0]
  expect(decision(s, await calculate(s), risk)).toBe('insufficient')
  s.des.splitDistance = 1
  s.des.lanes = 2
  expect(decision(s, await calculate(s), c)).toBe('unsupported')
  s.des.lanes = 1
  s.des.arrival.kind = 'fixed'
  s.des.replications = 30
  s.des.phase = 'pilot'
  expect(decision(s, await calculate(s), risk)).toBe('uncertain')
})
test('Schema, midnight, untrusted output rejection and legacy units', () => {
  const p = examples(),
    s = p.scenarios[0]
  const restored = parseProject({ project: p, run: { injected: true } })
  expect(restored).toEqual(p)
  expect(projectSchema.safeParse({ ...p, scenarios: [s, s] }).success).toBe(false)
  expect(
    parseProject([{ name: 'test', model: 'MMk', mu: 450, k: 1, lambda: 300, unitType: 'car', Wq_sec: -333 }])
      .scenarios[0].quick.service,
  ).toBe(8)
  expect(() => parseProject([{ name: 'bad', model: 'MMk' }])).toThrow()
  expect(timeLabel({ ...s, start: '23:30' }, 3600)).toBe('2026-12-30 00:30:00')
})
test('Profile mapping validates totals, intervals, unit conversion and cross-midnight rows', () => {
  const demo = examples().scenarios[0]
  const raw = existsSync('QA2/demand.csv')
    ? readFileSync('QA2/demand.csv', 'utf8')
    : 'gate,direction,start,end,count_veh\nA,in,17:00,17:15,80\nA,in,17:15,17:30,70\nA,in,17:30,17:45,80\nA,in,17:45,18:00,70'
  const mapping = guess(sheet(raw).headers)
  const x = periods(raw, mapping, demo, 'platoon', 'count')
  expect(desSchema.parse({ ...demo.des, arrival: x.arrival }).arrival.periods.map((p) => p.value)).toEqual([
    80, 70, 80, 70,
  ])
  expect([...x.groups.values()]).toEqual([300])
  expect(() => periods(raw, mapping, demo, 'poisson', 'rate')).toThrow('COUNT_RATE')
  expect(() => periods(raw.replace(',80', ','), mapping, demo, 'fixed', 'count')).toThrow('Row 2')
  expect(() => periods(raw.replace('17:00', '17:02'), mapping, demo, 'fixed', 'count')).toThrow('GAP')
  const midnight = 'start\tend\tcount\n23:30\t23:45\t75\n23:45\t00:30\t225'
  const profile = periods(
    midnight,
    guess(sheet(midnight).headers),
    { ...demo, start: '23:30' },
    'constant',
    'count',
  )
  expect(profile.arrival.periods[0]).toEqual({
    start: 0,
    end: 900,
    kind: 'constant',
    unit: 'count',
    value: 75,
  })
  const observed = 'arrival_s,class_id\n0,car\n2.001,car'
  expect(periods(observed, guess(sheet(observed).headers), demo, 'observed', 'count').arrival.times).toEqual([
    0, 2.001,
  ])
})
test('R5 random search confirms a single pilot choice on another stream', async () => {
  const s = examples().scenarios[0]
  s.des.arrival.kind = 'fixed'
  s.des.replications = 32
  s.des.precision = 0.2
  const risk: Criterion = {
    ...c,
    metric: 'risk',
    threshold: 0.99,
    population: metrics.risk[1],
    unit: 'fraction',
  }
  const rows = await compare([s], risk, { variable: 'service', low: 2, high: 4, increment: 1 })
  expect(rows).toHaveLength(5)
  expect(rows[3].assessment).toBe('candidate')
  expect(rows[4].testValue).toBe(4)
  expect(rows[4].scenario.des.phase).toBe('confirm')
  expect(rows[3].scenario.des.phase).toBe('pilot')
  expect(rows[4].assessment).toBe('pass')
  expect(rows[4].ci?.[1]).toBeLessThan(0.99)
})
