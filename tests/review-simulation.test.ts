import { describe, expect, it } from 'vitest'
import { calculate, decision, freshCriterion, compare, optimum } from '../src/design'
import { examples } from '../src/domain'

const reviewed = {
  ...freshCriterion('exceed'),
  threshold: 0,
  source: 'QA check',
  status: 'reviewed' as const,
}
function noNewArrivals() {
  const s = examples().scenarios[0]
  s.des.arrival.kind = 'constant'
  s.des.arrival.rate = 0
  s.criterion = reviewed
  return s
}
describe('Capacity decisions require traffic exposure', () => {
  it('does not choose a rate when all tests have no vehicles', async () => {
    const s = noNewArrivals()
    const rows = await compare([s], reviewed, { variable: 'hourly', low: 450, high: 1200, increment: 150 })
    expect(optimum(rows, 'hourly')?.testValue).toBeUndefined()
    expect(rows.every((r) => r.assessment === 'insufficient')).toBe(true)
  })
  it('evaluates a waiting queue even when no new vehicles arrive', async () => {
    const s = noNewArrivals()
    s.des.initialQueue = 1
    expect(decision(s, await calculate(s), reviewed)).toBe('pass')
    s.des.initialQueue = 8
    expect(decision(s, await calculate(s), reviewed)).toBe('exceeds')
  })
  it('considers all replications when the displayed replication is empty', async () => {
    const s = noNewArrivals()
    s.des.arrival.kind = 'poisson'
    s.des.replications = 40
    const empty = await calculate(s)
    expect.soft(decision(s, empty, reviewed)).toBe('insufficient')
    s.des.arrival.rate = 0.5
    const populated = await calculate(s)
    const noCars = populated.des!.summaries.find((x) => !x.arrivals)!
    const withCars = populated.des!.summaries.find((x) => x.arrivals)!
    expect(noCars).toBeDefined()
    expect(withCars).toBeDefined()
    const fromEmpty = decision(s, await calculate(s, noCars.replication), reviewed)
    const fromPopulated = decision(s, await calculate(s, withCars.replication), reviewed)
    expect(fromEmpty).toEqual(fromPopulated)
    expect(fromEmpty).toBe('pass')
  })
})
