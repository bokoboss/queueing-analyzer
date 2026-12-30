import { describe, expect, it } from 'vitest'
import { simulate } from '../src/des'
import { arrivals } from '../src/des/arrivals'
import { sample, type Draft } from '../src/guided/model'
import { guidedDraft, guidedPeriod, guidedScenario } from '../src/guidedScenario'

describe('Editing the analysis window from project settings', () => {
  const base: Draft = { ...sample, pattern: 'unsure', serviceUnit: 'hourly' }

  it('keeps 300 arrivals and recalculates the same groups as changing the wizard end time', () => {
    const before = guidedScenario(base)
    const after = guidedPeriod(before, '07:00', 1800)!.scenario!
    expect(after).toEqual(guidedScenario({ ...base, end: '07:30' }, false, before))
    expect(after.guide).toMatchObject({ unsure: true, unit: 'hourly', parts: [[1800, 300]] })
    expect(after.des.arrival).toMatchObject({ kind: 'platoon', group: 10, spacing: 2, cycle: 60 })
    expect(simulate(after.des, 'short').metrics).toMatchObject({ arrivals: 300, peakM: 486 })
    expect(guidedDraft(after)).toMatchObject({ total: '300', end: '07:30', pattern: 'unsure' })
    expect(guidedPeriod(after, '07:00', 3600)!.scenario).toEqual(before)
  })

  it.each(['even', 'group', 'fixed'] as const)('preserves the selected %s schedule over midnight', (mode) => {
    const before = guidedScenario(base, true, undefined, mode)
    const after = guidedPeriod(before, '23:50', 600, true)!.scenario!
    expect(after).toEqual(guidedScenario({ ...base, start: '23:50', end: '00:00' }, true, before))
    expect(after.guide).toMatchObject({ mode, gap: 1, unsure: true })
    expect(arrivals(after.des, 0)).toHaveLength(300)
    expect(guidedDraft(after)).toMatchObject({ start: '23:50', end: '00:00' })
  })

  it.each([0, 1, 309])('preserves exactly %i arrivals and a custom source', (count) => {
    const before = {
      ...guidedScenario({ ...base, total: String(count), zero: count === 0 }),
      source: 'Morning count',
    }
    const after = guidedPeriod(before, '07:00', 1800)!.scenario!
    expect(arrivals(after.des, 0)).toHaveLength(count)
    expect(guidedDraft(after)).toMatchObject({ total: String(count) })
    expect(after.source).toBe('Morning count')
  })

  it('rejects invalid periods and over-dense manually grouped arrivals before overwriting a saved scenario', () => {
    const original = guidedScenario(sample)
    for (const duration of [NaN, -60, 0, 1, 59, 60.1, 1801, 86400]) {
      expect(guidedPeriod(original, '07:00', duration)?.error).toContain('ระยะเวลาวัด')
    }
    expect(guidedPeriod(original, '', 1800)?.error).toContain('เวลาเริ่ม')
    expect(guidedPeriod(original, '07:00', 300, true)?.error).toContain('at most 1 s')
    expect(guidedPeriod(original, '07:00', 3600)?.scenario).toBe(original)
  })

  it('leaves custom advanced settings and timestamped demand outside the total-count conversion', () => {
    const original = guidedScenario(base)
    const advanced = { ...original, des: { ...original.des, reserve: 3 } }
    const intervals = guidedScenario({ ...base, input: 'table', table: '07:00,08:00,300' })
    const recorded = guidedScenario({ ...base, input: 'times', times: '07:30:05' })
    for (const s of [advanced, intervals, recorded]) expect(guidedPeriod(s, '07:00', 1800)).toBeUndefined()
  })
})
