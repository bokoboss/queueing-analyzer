import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { scenario, parseProject } from '../src/domain'
import { guess, sheet, periods } from '../src/import'
import { calculate } from '../src/design'
const s = scenario('Importer', true)
const raw = 'direction,start,end,count_veh\nin,17:00,17:30,7\nin,17:30,18:00,3'
const map = guess(sheet(raw).headers)
describe('Import totals', () => {
  it('accepts the Thai interval and timestamp headings used by guided entry', () => {
    const table = 'เวลาเริ่ม,เวลาสิ้นสุด,จำนวนรถ\n17:00,17:30,12\n17:30,18:00,9'
    const totals = periods(table, guess(sheet(table).headers), s, 'constant', 'count')
    expect(totals.groups.get('A / in')).toBe(21)
    const timed = 'เวลามาถึง\n17:00:05\n17:00:07'
    expect(periods(timed, guess(sheet(timed).headers), s, 'observed', 'count').arrival.times).toEqual([5, 7])
  })
  it('allocates a whole count once to one gate per vehicle with deterministic ties', () => {
    const a = periods(raw, map, s, 'fixed', 'count', 'A=50,B=50')
    const b = periods(raw, map, { ...s, gateId: 'B' }, 'fixed', 'count', 'A=50,B=50')
    expect(a.arrival.periods.map((p) => p.value)).toEqual([4, 2])
    expect(b.arrival.periods.map((p) => p.value)).toEqual([3, 1])
    expect([...a.groups.values()]).toEqual([6, 4])
    expect([...a.groups]).toEqual([...b.groups])
  })
  it('preserves fractional rates and midnight rollovers', () => {
    const data = 'direction,start,end,rate_veh_h\nin,23:30,00:30,77'
    const a = periods(
      data,
      guess(sheet(data).headers),
      { ...s, start: '23:30' },
      'poisson',
      'rate',
      'A=30,B=70',
    )
    expect(a.arrival.periods[0]).toMatchObject({ start: 0, end: 3600, value: 23.1 })
  })
  it('rejects inconsistent shares and double allocation', () => {
    expect(() => periods(raw, map, s, 'fixed', 'count', 'A=40,B=40')).toThrow('SHARES_SUM_100')
    expect(() => periods(raw, map, s, 'fixed', 'count', 'A=50,A=50')).toThrow('SHARE_GATES')
    expect(() => periods(raw, { ...map, gate: 'gate' }, s, 'fixed', 'count', 'A=50,B=50')).toThrow(
      'ALREADY_ASSIGNED',
    )
  })
})
it.each(['Gates', 'Operations'])('reopens and runs %s examples', async (name) => {
  const p = parseProject(JSON.parse(readFileSync('examples/' + name + '.json', 'utf8')))
  for (const a of p.scenarios) {
    const result = await calculate(a)
    expect(result.trace.length).toBeGreaterThan(4)
    if (a.name === 'G08') expect(result.des!.metrics.peakM).toBe(48)
    if (a.name === 'A01') expect(result.quick!.Wq).toBeCloseTo(16)
  }
})
