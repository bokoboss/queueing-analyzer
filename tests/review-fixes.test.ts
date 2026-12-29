import { it, expect } from 'vitest'
import { examples, projectSchema } from '../src/domain'
import { isFull, previewProject, refreshTrial, trialName } from '../src/guided/alternatives'
import { sample, type Draft } from '../src/guided/model'
import { guidedProject } from '../src/guidedScenario'

it('a review or unit switch preserves the declared survey source until the assumptions change', () => {
  const p = guidedProject(sample, false)
  const s = { ...p.scenarios[0], sourceType: 'survey' as const, source: 'Count sheet 07:00' }
  const unchanged = guidedProject({ ...sample, serviceUnit: 'hourly' }, true, p, s)
  expect(unchanged.scenarios[0]).toMatchObject({ sourceType: 'survey', source: s.source })
  const changed = guidedProject({ ...sample, service: '3' }, false, p, s)
  expect(changed.scenarios[0]).toMatchObject({ sourceType: 'assumption', source: s.source })
})

it('updates generated trial labels on edits, including after switching interface language', () => {
  for (const pattern of ['group', 'unsure'] as const) {
    const data: Draft = { ...sample, serviceUnit: 'hourly', service: '3', pattern }
    const p = guidedProject(data, false)
    const original = p.scenarios[0]
    const trial = { ...original, parentId: 'previous', name: trialName(3, 'hourly', false, original.guide) }
    const edited = guidedProject({ ...data, service: '6' }, true, p, trial).scenarios[0]
    expect(edited.des.service.mean).toBe(6)
    expect(edited.name).toContain('600 คัน/ชั่วโมง/ช่อง')
    expect(edited.name).not.toContain('1,200')
    const custom = { ...trial, name: 'Gate A · 1,200 past survey' }
    expect(guidedProject({ ...data, service: '6' }, true, p, custom).scenarios[0].name).toBe(custom.name)
    expect(refreshTrial(trial, { ...edited, name: 'North entrance' }).name).toBe('North entrance')
    expect(p.scenarios[0]).toEqual(original)
  }
})

it('keeps a full project and its trial view valid without overwriting any saved alternative', () => {
  const p = examples()
  const sample = p.scenarios[0]
  expect(isFull(p)).toBe(false)
  const trial = { ...sample, id: 'trial' }
  expect(previewProject(p, trial).scenarios).toHaveLength(5)
  p.scenarios = Array.from({ length: 500 }, (_, i) => ({ ...sample, id: String(i) }))
  p.activeId = '0'
  expect(isFull(p)).toBe(true)
  const preview = previewProject(p, trial)
  expect(projectSchema.safeParse(preview).success).toBe(true)
  expect(preview.activeId).toBe('trial')
  expect(p.activeId).toBe('0')
  expect(p.scenarios).toHaveLength(500)
  expect(p.scenarios.some((a) => a.id === 'trial')).toBe(false)
})
