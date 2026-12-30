import { expect, it } from 'vitest'
import { scenario, scenarioSchema } from '../src/domain'
import { editRawSimulation, editSimulation } from '../src/sampling'

const base = scenario('Baseline', true)
const poisson = { ...base.des.arrival, kind: 'poisson' as const }

it('uses the configured limits and returns to one run when randomness is removed', () => {
  const random = editSimulation(base, { arrival: poisson })
  expect(random.des.replications).toBe(100)
  expect(editSimulation(random, { maxRuns: 45 }).des.replications).toBe(45)
  expect(editSimulation(random, { minRuns: 120 }).des.replications).toBe(120)
  expect(editSimulation(random, { arrival: base.des.arrival }).des.replications).toBe(1)
  expect(
    editSimulation(base, { service: { ...base.des.service, kind: 'exponential' } }).des.replications,
  ).toBe(100)
  expect(editSimulation(base, { arrival: { ...poisson, kind: 'fixed', count: 300 } }).des.replications).toBe(
    100,
  )
})

it('handles zero demand, unfinished edits and imported random periods', () => {
  const empty = editSimulation(base, { arrival: { ...poisson, rate: 0 } })
  expect(empty.des.replications).toBe(1)
  const draft = editSimulation(empty, { arrival: { ...poisson, rate: NaN } })
  expect(editSimulation(draft, { arrival: poisson }).des.replications).toBe(100)
  const profile = editSimulation(base, { arrival: { ...poisson, kind: 'profile', periods: [] } })
  const valid = editSimulation(profile, {
    arrival: {
      ...profile.des.arrival,
      periods: [{ start: 0, end: 3600, kind: 'fixed', unit: 'count', value: 20 }],
    },
  })
  expect(valid.des.replications).toBe(100)
})

it('retains manual counts and existing stochastic projects, including one run', () => {
  for (const replications of [1, 7, 100, 180]) {
    const manual = scenarioSchema.parse(editSimulation(base, { replications }))
    expect(editSimulation(manual, { arrival: poisson }).des.replications).toBe(replications)
    const legacy = scenarioSchema.parse({ ...base, des: { ...base.des, arrival: poisson, replications } })
    expect(editSimulation(legacy, { storage: 23 }).des.replications).toBe(replications)
  }
})

it('recognizes unchanged automatic counts in raw data, including a tighter run limit', () => {
  const storage = editRawSimulation(base, JSON.stringify({ ...base.des, storage: 32 }))
  expect(storage.des.storage).toBe(32)
  expect(editSimulation(storage, { arrival: poisson }).des.replications).toBe(100)
  const random = editRawSimulation(base, JSON.stringify({ ...base.des, arrival: poisson }))
  expect(random.des.replications).toBe(100)
  const capped = editRawSimulation(random, JSON.stringify({ ...random.des, maxRuns: 45 }))
  expect(capped.des.replications).toBe(45)
  expect(
    editRawSimulation(capped, JSON.stringify({ ...capped.des, arrival: base.des.arrival })).des.replications,
  ).toBe(1)
})

it('keeps explicit and legacy run counts through raw edits and resets only on omission', () => {
  expect(editRawSimulation(base, JSON.stringify(base.des))).toBe(base)
  const random = editSimulation(base, { arrival: poisson })
  const one = editRawSimulation(random, JSON.stringify({ ...random.des, replications: 1 }))
  const manual = editSimulation(base, { replications: 1 })
  const legacy = scenarioSchema.parse({ ...base, des: { ...base.des, arrival: poisson } })
  for (const s of [one, manual, legacy]) {
    const raw = { ...s.des, storage: 47, arrival: poisson }
    expect(editRawSimulation(s, JSON.stringify(raw)).des.replications).toBe(1)
    expect(editRawSimulation(s, JSON.stringify({ ...raw, replications: undefined })).des.replications).toBe(
      100,
    )
  }
  expect(() => editRawSimulation(random, JSON.stringify({ ...random.des, replications: 0 }))).toThrow()
  expect(() =>
    editRawSimulation(one, JSON.stringify({ ...one.des, replications: 300, maxRuns: 50 })),
  ).toThrow()
})
