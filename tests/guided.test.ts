import { describe, expect, it } from 'vitest'
import {
  arrivalTimes,
  clock,
  demand,
  describe as describeArrivals,
  exampleRows,
  fresh,
  groupValues,
  modes,
  patternNeeded,
  period,
  problemAt,
  range,
  sample,
  span,
  usesSampleRows,
  type Draft,
} from '../src/guided/model'
import { serviceSeconds } from '../src/serviceRate'

function demandFor(d: Draft) {
  const v = demand(d)
  if ('reason' in v) throw Error(v.reason)
  return v
}

describe('guided queue entry', () => {
  it('separates an omitted count from a confirmed zero with vehicles already waiting', () => {
    for (const total of ['', ' ', '-1', '1.1', '10001', '1e3', 'NaN'])
      expect(problemAt({ ...fresh, total }, 1).total).toBeTruthy()
    const d = { ...fresh, total: '0', initial: '3' }
    expect(problemAt(d, 1).zero).toBeTruthy()
    expect(problemAt({ ...d, zero: true }, 1)).toEqual({})
    expect(patternNeeded(demandFor(d))).toBe(false)
    expect(problemAt({ ...d, total: '9998' }, 3).initial).toBeTruthy()
    const zeroTable: Draft = { ...sample, input: 'table', table: '07:00,08:00,0' }
    expect(problemAt(zeroTable, 1).zero).toBeTruthy()
  })
  it('requires a valid site and time window, including a midnight crossing', () => {
    for (const patch of [{ gate: '\t ' }, { start: '24:00' }, { end: '7:62' }, { end: '07:00' }])
      expect(problemAt({ ...sample, ...patch }, 0)).not.toEqual({})
    const overnight = { ...sample, start: '23:30', end: '00:15' }
    expect(period(overnight)).toBe(2700)
    expect(range(overnight, true)).toBe('23:30–00:15 next day')
    expect(span(period(overnight))).toBe('45 นาที')
    expect(clock(86401.125)).toBe('00:00:01.125')
    expect(range({ ...sample, start: '705', end: '1100' })).toBe('07:05–11:00')
    expect(problemAt({ ...sample, start: '2500' }, 0).start).toBeTruthy()
  })
  it('uses the selected unit as display state and never rounds reciprocal rates during entry', () => {
    const recurring = serviceSeconds('477', 'hourly')
    expect(+recurring).toBe(3600 / 477)
    for (const service of ['0.001', '604800', recurring]) {
      for (const serviceUnit of ['hourly', 'seconds'] as const)
        expect(problemAt({ ...sample, serviceUnit, service }, 3)).toEqual({})
    }
    for (const service of ['', '0', '0.0001', '604800.001', '0xF', 'NaN', '-1', 'Infinity']) {
      expect(problemAt({ ...sample, serviceUnit: 'hourly', service }, 3).service).toBeTruthy()
      expect(problemAt({ ...sample, serviceUnit: 'hourly', service }, 3, true).service).toContain('hourly')
    }
  })
  it('validates lane counts and space without silently filling missing fields', () => {
    for (const patch of [
      { lanes: 0 },
      { lanes: 5 },
      { lanes: 1.5 },
      { storage: '' },
      { storage: '-1' },
      { pitch: '0' },
      { pitch: '5000' },
      { initial: '-1' },
    ])
      expect(problemAt({ ...sample, ...patch }, 3)).not.toEqual({})
    expect(problemAt({ ...sample, lanes: 4, storage: '0' }, 3)).toEqual({})
  })
  it('preserves the original gate example and compares equal totals when unsure about the pattern', () => {
    const d: Draft = { ...sample, pattern: 'unsure' }
    const v = demandFor(d)
    expect(modes(d, v)).toEqual(['even', 'group', 'fixed'])
    expect(groupValues(d, v)).toEqual({ size: 10, gap: 2 })
    expect(describeArrivals(d, v, 'group', true)).toContain('120 s')
    expect(arrivalTimes(d, v, 'even').slice(0, 3)).toEqual([0, 12, 24])
    expect(arrivalTimes(d, v, 'group').slice(8, 12)).toEqual([16, 18, 120, 122])
    expect(problemAt({ ...sample, pattern: '' }, 2).pattern).toContain('ยังไม่แน่ใจ')
    expect(problemAt({ ...sample, pattern: '' }, 2, true).pattern).toContain('Not sure')
  })
  it('respects a short last group and preserves each interval count without leaking across its boundary', () => {
    const d: Draft = {
      ...sample,
      input: 'table',
      table: 'จำนวนรถ (คัน), สิ้นสุด, เริ่ม\n13,07:15,07:00\n0,07:30,07:15\n108,08:00,07:30',
      pattern: 'unsure',
    }
    const v = demandFor(d)
    for (const mode of modes(d, v)) {
      if (mode === 'fixed') continue // Random arrivals are drawn per run by the engine.
      const times = arrivalTimes(d, v, mode)
      expect(times).toHaveLength(121)
      expect(times).toEqual([...times].sort((a, b) => a - b))
      for (const p of v.parts) expect(times.filter((s) => s >= p.start && s < p.end)).toHaveLength(p.count)
    }
  })
  it('accepts Thai and English samples and labels only the active source as sample data', () => {
    for (const en of [true, false]) {
      const d: Draft = { ...sample, input: 'table', sampleRows: { table: true, times: false } }
      d.table = exampleRows(d, en)
      const v = demandFor(d)
      expect(v.count).toBe(300)
      expect(v.parts.map((p) => p.count)).toEqual([75, 75, 75, 75])
      expect(usesSampleRows(d)).toBe(true)
      expect(usesSampleRows({ ...d, input: 'total' })).toBe(false)
      expect(usesSampleRows({ ...d, input: 'times' })).toBe(false)
    }
  })
  it('reports the row and required boundary for gaps, overlaps and incomplete pasted intervals', () => {
    const d: Draft = { ...sample, input: 'table', table: '07:00,07:15,1\n07:16,08:00,2' }
    expect(problemAt(d, 1).table).toContain('แถวที่ 2')
    expect(problemAt(d, 1, true).table).toContain('07:15:00')
    for (const table of [
      '07:00,07:15,1\n07:14,08:00,3',
      '07:00,07:15,1',
      '07:00,08:00,',
      '07:00,08:00,1.55',
      '08:00,08:01,2',
      'เริ่ม,สิ้นสุด,อื่น\n07:00,08:00,1',
    ])
      expect(problemAt({ ...d, table }, 1).table).toBeTruthy()
  })
  it('identifies the interval limiting group spacing and suggests a valid gap', () => {
    const d: Draft = { ...sample, input: 'table', table: '07:00\t07:50\t80\n07:50\t08:00\t400' }
    expect(problemAt(d, 2).gap).toContain('07:50:00–08:00:00')
    expect(problemAt(d, 2, true).gap).toContain('1.5 s')
    expect(problemAt({ ...d, gap: '1.5' }, 2)).toEqual({})
    expect(groupValues({ ...d, pattern: 'unsure' }, demandFor(d)).gap).toBe(0.75)
  })
  it('skips the pattern step for individual arrivals and applies an exclusive end across midnight', () => {
    const d: Draft = {
      ...sample,
      input: 'times',
      pattern: '',
      start: '23:30',
      end: '00:30',
      times: 'เวลา\n23:59:59\n00:00:00\n00:00:00\n00:00:01.1',
    }
    const v = demandFor(d)
    expect(patternNeeded(v)).toBe(false)
    expect(modes(d, v)).toEqual(['times'])
    expect(arrivalTimes(d, v, 'times')).toEqual([1799, 1800, 1800, 1801.1])
    for (const times of ['23:59\n23:58', '00:30', '23:22', 'abc', '25:00', '00:00:00.0001'])
      expect(problemAt({ ...d, times }, 1).times).toBeTruthy()
  })
})
