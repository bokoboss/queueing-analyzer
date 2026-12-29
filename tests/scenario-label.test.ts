import { describe, expect, it } from 'vitest'
import { examples, scenario } from '../src/domain'
import { rowLabel, scenarioLabel } from '../src/scenarioLabel'

describe('Gate example labels', () => {
  it('localizes the four cases without editing stored input or design grid names', () => {
    const p = examples()
    const original = structuredClone(p)
    expect(p.scenarios.map((s) => scenarioLabel(s, true))).toEqual([
      'Baseline — 8 s/vehicle',
      'Alternative 1 — 6 s/vehicle',
      'Alternative 2 — 4 s/vehicle',
      'Alternative 3 — 3 s/vehicle',
    ])
    const s = p.scenarios[2]
    expect(rowLabel({ name: s.name, scenario: s })).toBe('ทางเลือกที่ 2 — บริการ 4 วินาที/คัน')
    expect(rowLabel({ name: '4 s × 2', scenario: s })).toBe('4 s × 2')
    expect(p).toEqual(original)
  })

  it('leaves custom labels, user inputs and unrelated synthetic cases unchanged', () => {
    const s = scenario('G03')
    expect(scenarioLabel(s)).toBe('G03')
    s.source = 'Synthetic · G series'
    s.sourceType = 'survey'
    expect(scenarioLabel(s)).toBe('G03')
    s.sourceType = 'synthetic'
    s.source = 'Another project'
    expect(scenarioLabel(s)).toBe('G03')
    const copy = { ...examples().scenarios[0], name: 'North gate' }
    expect(scenarioLabel(copy)).toBe('North gate')
  })

  it('shows the effective fixed time only when it applies to all vehicles', () => {
    const s = examples().scenarios[0]
    s.des.service.mean = 7.5
    expect(scenarioLabel(s)).toBe('กรณีฐาน — บริการ 7.5 วินาที/คัน')
    s.des.classes[0].service = { ...s.des.service, mean: 5 }
    expect(scenarioLabel(s)).toBe('กรณีฐาน')
    delete s.des.classes[0].service
    s.des.service.kind = 'exponential'
    expect(scenarioLabel(s, true)).toBe('Baseline')
    s.des.service.kind = 'constant'
    s.mode = 'quick'
    expect(scenarioLabel(s, true)).toBe('Baseline')
  })
})
