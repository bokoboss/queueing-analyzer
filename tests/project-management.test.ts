import { describe, expect, it } from 'vitest'
import { examples, newProject, projectSchema, removeActiveScenario } from '../src/domain'
import { display, displayEstimate } from '../src/trace'

describe('Removing the active scenario', () => {
  it('detaches only direct children, preserving siblings, descendants and the original for undo', () => {
    const p = examples()
    const [first, second, third, fourth] = p.scenarios
    third.parentId = second.id
    fourth.parentId = third.id
    p.activeId = second.id
    const original = structuredClone(p)
    const next = removeActiveScenario(p)
    expect(p).toEqual(original)
    expect(projectSchema.parse(next)).toEqual({
      ...p,
      activeId: third.id,
      revision: p.revision + 1,
      scenarios: [first, { ...third, parentId: '' }, fourth],
    })
  })
  it('selects the previous scenario after deleting the last and refuses an empty project', () => {
    const p = examples()
    p.activeId = p.scenarios[3].id
    expect(removeActiveScenario(p).activeId).toBe(p.scenarios[2].id)
    expect(() => removeActiveScenario(newProject('Empty'))).toThrow('SCENARIO_UNAVAILABLE')
  })
})

it('uses a bound only for small positive estimates, keeping zeros, missing values and precise traces distinct', () => {
  const en = (_th: string, english: string) => english
  expect(displayEstimate(0, en)).toBe('0')
  expect(displayEstimate(null, en)).toBe('N/A')
  expect(displayEstimate(0.00099999, en)).toBe('Less than 0.001')
  expect(displayEstimate(0.001, en)).toBe('0.001')
  expect(displayEstimate(3.625e-19, (thai) => thai)).toBe('น้อยกว่า 0.001')
  expect(display(3.625e-19)).toBe('3.625e-19')
})
