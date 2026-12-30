import { expect, it, describe } from 'vitest'
import { newProject, parseProject, projectSchema, scenario } from '../src/domain'
import { guidedDraft, guidedProject, guidedScenario } from '../src/guidedScenario'
import { type Draft, sample, arrivalTimes, clock, demand } from '../src/guided/model'
import { exampleDes, simulate } from '../src/des'
import { arrivals } from '../src/des/arrivals'
import { compare, freshCriterion, optimum, vary, appliedGrid } from '../src/design'
import { serviceNumber, serviceSeconds, validService } from '../src/serviceRate'

describe('Guided entry in the real project format', () => {
  it('samples arrival times at the observed total, including peaks above the grouped example', () => {
    const d: Draft = { ...sample, pattern: 'unsure' }
    const base = guidedScenario(d)
    expect(base.guide?.mode).toBe('group')
    expect(base.des.replications).toBe(1)
    const random = guidedScenario(d, true, base, 'fixed')
    expect(random.des.arrival).toMatchObject({ kind: 'fixed', count: 300 })
    const result = simulate(random.des, 'random')
    expect(result.statistics).toMatchObject({ random: true, runs: 100, peak: { p50: 42, p95: 60 } })
    expect(result.summaries.every((r) => r.arrivals === 300)).toBe(true)
    expect(result.summaries.filter((r) => r.peakM > 48)).toHaveLength(16)
    expect(guidedScenario(guidedDraft(random)!, true, random).des).toEqual(random.des)
    expect(guidedScenario(d, false, random, 'even').des.replications).toBe(1)
  })
  it('randomises within each measured interval, preserving empty intervals and actual timestamps', () => {
    const d: Draft = {
      ...sample,
      input: 'table',
      pattern: 'unsure',
      table: '07:00,07:15,13\n07:15,07:30,0\n07:30,08:00,108',
    }
    const s = guidedScenario(d, false, undefined, 'fixed')
    expect(s.des.arrival.kind).toBe('profile')
    for (const seed of [1, 2, 3]) {
      const times = arrivals(s.des, seed).map((x) => x.t / 1000)
      expect(times.filter((t) => t < 900)).toHaveLength(13)
      expect(times.filter((t) => t >= 1800 && t < 3600)).toHaveLength(108)
      expect(times).toHaveLength(121)
    }
    expect(arrivals(s.des, 1)).not.toEqual(arrivals(s.des, 2))
    expect(guidedDraft(s)?.pattern).toBe('unsure')
    const actual = guidedScenario({ ...d, input: 'times', times: '07:00:12\n07:00:15' }, false, s)
    expect(actual.des).toMatchObject({ arrival: { kind: 'observed', times: [12, 15] }, replications: 1 })
  })
  it('keeps long tables with more intervals than vehicles valid for the random row', () => {
    const start = 7 * 3600
    const rows = Array.from({ length: 10000 }, (_, i) =>
      [clock(start + i), clock(start + i + 1), 0].join(','),
    )
    rows.push([clock(start + 10000), '10:00', 2].join(','))
    const d: Draft = { ...sample, end: '10:00', input: 'table', pattern: 'unsure', table: rows.join('\n') }
    const s = guidedScenario(d, false, undefined, 'fixed')
    expect(s.des.arrival.periods).toHaveLength(10001)
    const vehicles = arrivals(s.des, 12)
    expect(vehicles).toHaveLength(2)
    expect(vehicles.every(({ t }) => t >= 10000000 && t < 10800000)).toBe(true)
  })
  it('maps the example to a native platoon and uses the original engine', () => {
    const s = guidedScenario({ ...sample, service: serviceSeconds('450', 'hourly'), serviceUnit: 'hourly' })
    expect(s.des.service.mean).toBe(8)
    expect(s.des.arrival.kind).toBe('platoon')
    expect(simulate(s.des, 'guide').metrics).toEqual(simulate(exampleDes(), 'ref').metrics)
    expect(simulate(vary(s, 'hourly', 1200).des, 'alt').metrics.peakM).toBe(24)
  })
  it('round-trips inputs without storing unused paste fields or resetting metadata', () => {
    const d: Draft = {
      ...sample,
      input: 'table',
      pattern: 'unsure',
      start: '23:00',
      end: '00:30',
      table: '23:00,00:00,303\n00:00,00:30,22',
      times: 'private',
      serviceUnit: 'hourly',
      service: serviceSeconds('477', 'hourly'),
    }
    const initial = guidedProject(d, false)
    expect(JSON.stringify(initial)).not.toContain('private')
    const project = parseProject(JSON.parse(JSON.stringify(initial)))
    const s = project.scenarios[0]
    expect(s.des.arrival.times.length).toBe(325)
    const recovered = guidedDraft(s, true)!
    expect(recovered).toMatchObject({
      start: '23:00',
      end: '00:30',
      pattern: 'unsure',
      serviceUnit: 'hourly',
      service: d.service,
    })
    const updated = guidedProject(recovered, true, project, { ...s, phase: 'Reviewed' })
    expect(updated.scenarios).toHaveLength(1)
    expect(updated.scenarios[0]).toMatchObject({ phase: 'Reviewed', id: s.id, des: s.des })
    const alt = guidedScenario(recovered, true, s, 'even')
    expect(alt.des.arrival.kind).toBe('profile')
    expect(alt.des.arrival.periods.map((x) => x.value)).toEqual([303, 22])
    expect(guidedScenario(guidedDraft(alt)!, true, alt).des).toEqual(alt.des)
  })
  it('preserves exact counts and moment spacing, including cases with partial last groups', () => {
    for (const n of [1, 7, 23, 300, 310, 329, 400, 901]) {
      const d = { ...sample, total: String(n), pattern: 'unsure' } as Draft
      const v = demand(d)
      if ('reason' in v) throw Error(v.reason)
      const s = guidedScenario(d)
      expect(arrivals(s.des, 0).map((x) => x.t / 1000)).toEqual(
        arrivalTimes(d, v, n === 1 ? 'even' : 'group'),
      )
    }
  })
  it('handles actual timestamps, blank vs zero and four lanes with a starting queue', () => {
    const s = guidedScenario({ ...sample, input: 'times', times: '07:00:00.123\n07:00:00.123\n07:59:12' })
    expect(s.des.arrival.times).toEqual([0.123, 0.123, 3552])
    expect(guidedScenario(guidedDraft(s)!).des).toEqual(s.des)
    for (const total of ['', '0']) expect(() => guidedScenario({ ...sample, total })).toThrow()
    const d = { ...sample, total: '0', zero: true, lanes: 4, initial: '8' }
    const x = guidedProject(d, false, newProject('Project'))
    expect(simulate(x.scenarios[0].des, 'initial').metrics).toMatchObject({
      arrivals: 0,
      initial: 8,
      peakM: 12,
    })
    expect(guidedDraft(x.scenarios[0])).toMatchObject({ zero: true })
  })
  it('does not reinterpret advanced project data as basic inputs', () => {
    const s = guidedScenario(sample)
    const edited = { ...s, des: { ...s.des, reserve: 3 } }
    expect(guidedDraft(edited)).toBeUndefined()
    expect(guidedDraft({ ...s, des: { ...s.des, service: { ...s.des.service, mean: NaN } } })).toBeUndefined()
    expect(
      guidedDraft({
        ...s,
        guide: {
          ...s.guide!,
          parts: [
            [10, 300],
            [3600, 40],
          ],
        },
      }),
    ).toBeUndefined()
    expect(guidedDraft(scenario('Old'))).toBeUndefined()
    expect(projectSchema.safeParse({ ...newProject('A'), scenarios: [edited], activeId: s.id }).success).toBe(
      true,
    )
  })
})
describe('Vehicle throughput per lane', () => {
  it('converts without rounding the stored service time when the displayed unit changes', () => {
    for (const hourly of [1, 123, 367, 450, 477, 1200, 1234.567, 3600000]) {
      const s = +serviceSeconds(String(hourly), 'hourly')
      expect(s).toBe(3600 / hourly)
      expect(serviceNumber(s, 'hourly')).toBe(String(hourly))
      expect(validService(s)).toBe(true)
    }
    expect(serviceSeconds('', 'hourly')).toBe('')
    for (const n of ['0', '-3', '1e309', 'abc', '3600001', '.0001'])
      expect(validService(+serviceSeconds(n, 'hourly'))).toBe(false)
  })
  it('searches per-lane throughput from smallest passing rate and preserves grid units', async () => {
    const s = guidedScenario(sample)
    const c = { ...freshCriterion('exceed'), threshold: 0, source: 'Test', status: 'reviewed' as const }
    const grid = { variable: 'hourly' as const, low: 450, high: 1200, increment: 150 }
    const rows = await compare([s], c, grid)
    expect(appliedGrid(rows)).toEqual(grid)
    const best = optimum(rows, 'hourly')
    expect(best?.testValue).toBe(
      Math.min(...rows.filter((r) => r.assessment === 'pass').map((r) => r.testValue!)),
    )
    expect(best?.scenario.des.service.mean).toBe(3600 / best!.testValue!)
    expect(best?.scenario.guide?.unit).toBe('hourly')
    expect(() => vary(s, 'hourly', 0)).toThrow('SERVICE_RATE_RANGE')
  })
})
