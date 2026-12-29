import { describe, test, expect } from 'vitest'
import katex from 'katex'
import {
  analyze,
  exampleQuick,
  legacy,
  models,
  presets,
  quickSchema,
  sensitivity,
  type QuickInput,
  type QuickResult,
} from '../src/analytical'
import oracle from './analytical_oracle.json'

const close = (actual: number | null, expected: number, abs = 1e-11, rel = 1e-10) => {
  expect(actual).not.toBeNull()
  expect(Math.abs(actual! - expected)).toBeLessThanOrEqual(abs + rel * Math.abs(expected))
}
const run = (x: Partial<QuickInput> = {}) => analyze({ ...exampleQuick(), ...x }, 'quick-test')
const probabilityMass = (r: QuickResult) => {
  close(r.pn.reduce((sum, prob) => sum + prob, 0) + r.tail!, 1)
  close(r.pq.reduce((sum, prob) => sum + prob, 0) + r.qTail!, 1)
  for (const p of [...r.pn, r.tail!, ...r.pq, r.qTail!]) {
    expect(p).toBeGreaterThanOrEqual(0)
    expect(p).toBeLessThanOrEqual(1)
  }
}

for (const [title, list] of Object.entries({
  '29-case independent oracle': oracle.main,
  'A03 near ρ=1': oracle.near,
  'M/M/c/K independent oracle': oracle.multi,
})) {
  describe(title, () => {
    test.each(list)('$model c=$c K=$K λ=$rate', (row) => {
      const r = run({
        lambda: row.rate,
        model: row.model as QuickInput['model'],
        c: row.c,
        K: 'K' in row ? row.K : 5,
      })
      probabilityMass(r)
      close(r.Wq, row.Wq)
      if ('L' in row && row.L !== undefined && row.Lq !== undefined) {
        close(r.L, row.L)
        close(r.Lq, row.Lq)
      }
      if ('Pblock' in row && row.Pblock !== undefined) close(r.Pblock, row.Pblock)
      if ('pn' in row && row.pn && row.tail !== undefined) {
        row.pn.forEach((p, i) => close(r.pn[i], p, 1e-32))
        close(r.tail, row.tail, 1e-32)
      }
    })
  })
}

test('A01 and C01 · substitution, means and variance effect', () => {
  const mm = run()
  const md = run({ model: 'M/D/1' })
  close(mm.Wq, 16)
  close(mm.Lq, 4 / 3)
  close(md.Wq, 8)
  close(md.Lq, 2 / 3)
  close(run({ model: 'M/G/1', sd: 8 }).Wq, 16)
  close(run({ model: 'M/G/1', sd: 4 }).Wq, 10)
  expect(run({ model: 'M/G/1', sd: 4 }).tail).toBeNull()
  expect(run({ model: 'M/G/1', sd: 0 }).pn).toEqual(md.pn)
  expect(mm.trace.find((t) => t.metricId === 'rho')?.substitution).toContain('300/450 = 2/3')
  expect(mm.trace.find((t) => t.metricId === 'Wq')?.substitution).toContain('(2/3)/(450−300) h × 3600')
  expect(md.trace.find((t) => t.metricId === 'Wq')?.dependencies).toContain('secondMoment')
  expect(md.trace.find((t) => t.metricId === 'Wq')?.noteTh).toContain('ครึ่ง')
})

test('A02 · preserve unstable cells, capacity break and 120% demand', () => {
  const x = { ...exampleQuick(), lambda: 650 }
  const grid = sensitivity(x)
  const one = grid[0].find((g) => g.input.lambda === 650)!
  const two = grid[1].find((g) => g.input.lambda === 650)!
  expect(one.state).toBe('unstable')
  expect(one.values.Wq).toBeNull()
  close(two.values.Wq, 8.72258, 5e-6)
  close(two.values.Lq, 1.5749103942652332)
  const cols = grid[0].map((g) => g.input.lambda)
  expect(cols.at(-1)).toBe(780)
  expect(new Set(cols).size).toBe(cols.length)
  for (const model of ['M/M/1', 'M/M/c', 'M/D/1', 'M/G/1'] as const) {
    const r = run({ model, lambda: 450 })
    expect(r.stable).toBe(false)
    expect([r.Wq, r.W, r.L, r.Lq, r.P0, r.Pwait, r.throughput, r.utilization].every((v) => v === null)).toBe(
      true,
    )
  }
})

test('A03 · K includes the service position, even when ρ ≥ 1', () => {
  const r = run({ model: 'M/M/1/K', lambda: 450 })
  close(r.Pblock, 1 / 6)
  close(r.Pwait, 4 / 5)
  close(r.L, 2.5)
  close(r.Lq, 5 / 3)
  close(r.Wq, 16)
  close(r.throughput, 375)
  close(r.utilization, 5 / 6)
  expect(r.stable).toBe(true)
  const loss = run({ model: 'M/M/c/K', lambda: 1500, c: 2, K: 2 })
  close(loss.Wq, 0)
  close(loss.Pwait, 0)
  close(loss.W, 8)
})

test('A04 · explicit upper tail, zero arrivals and invalid input', () => {
  const r = run({ lambda: 405 })
  close(r.tail, 0.9 ** 16)
  probabilityMass(r)
  expect(r.quantiles.map((q) => q.N)).toEqual([6, 18, 28, 43])
  expect(run({ lambda: 225 }).quantiles[0]).toEqual({ p: 0.5, N: 0, Q: 0 })
  for (const model of models) {
    const empty = run({ model, lambda: 0 })
    expect([empty.P0, empty.Wq, empty.Lq, empty.L, empty.throughput, empty.W]).toEqual([1, 0, 0, 0, 0, 8])
    probabilityMass(empty)
    expect(JSON.stringify(empty)).not.toMatch(/NaN|Infinity/)
  }
  for (const bad of [
    { c: 1.5 },
    { c: 0 },
    { K: 1.2 },
    { K: 0 },
    { model: 'M/M/c/K', c: 3, K: 1 },
    { c: 2 },
    { service: 0 },
    { service: '' },
    { lambda: '' },
    { lambda: null },
    { lambda: Infinity },
    { sd: -1 },
  ])
    expect(quickSchema.safeParse({ ...exampleQuick(), ...bad }).success).toBe(false)
})

test('Large c, near-saturation, long uniform and extreme overload', () => {
  const r = run({ model: 'M/M/c', c: 1024, lambda: 450 * 1024 - 0.00001 })
  expect(r.Wq).toBeGreaterThan(1e8)
  expect(r.warnings).toEqual(expect.arrayContaining(['NEAR_CAPACITY', 'PROBABILITY_UNDERFLOW']))
  probabilityMass(r)
  close(r.Lq, (r.Wq! * r.lambda) / 3600)
  const uniform = run({ model: 'M/M/1/K', K: 100000, lambda: 450 })
  close(uniform.L, 50000)
  const full = run({ model: 'M/M/c/K', K: 100000, c: 2, lambda: 1e9, service: 1e6 })
  close(full.throughput, (2 * 3600) / 1e6)
  close(full.utilization, 1)
  expect(full.Pblock).toBeGreaterThan(0.99999)
  expect(run({ model: 'M/D/1', lambda: 449.9999 }).warnings).toContain('QUANTILE_RANGE_EXCEEDED')
})

test('Independent random split reports the typical lane rather than pooled values', () => {
  const x = run({ model: 'M/M/c', lambda: 600, c: 2, independent: true })
  expect(x.Wq).toBe(run().Wq)
  expect(x.lambda).toBe(300)
  expect(x.c).toBe(1)
  expect(x.scope).toContain('per lane')
  expect(run({ model: 'M/M/c', lambda: 600, c: 2 }).Wq).toBeLessThan(x.Wq!)
})

test('Trace graph, renderable formulas and sample results agree', () => {
  for (const model of models) {
    for (const lambda of [0, 300, 450, 650]) {
      const result = run({ model, c: model.includes('/c') ? 2 : 1, lambda })
      const seen = new Set<string>()
      for (const t of result.trace) {
        expect(t.runId).toBe('quick-test')
        expect(t.dependencies.every((id) => seen.has(id))).toBe(true)
        expect(seen.has(t.stepId)).toBe(false)
        seen.add(t.stepId)
        expect(t.substitution).not.toMatch(/NaN|Infinity|undefined/)
        expect(katex.renderToString(t.expression, { throwOnError: true })).toContain('katex')
        if (typeof result[t.metricId as keyof QuickResult] === 'number')
          expect(result[t.metricId as keyof QuickResult]).toBe(t.rawValue)
      }
    }
  }
})

test('All eight original presets, honest instability, safe legacy migration', () => {
  expect(presets).toHaveLength(8)
  expect(presets.filter((p) => !run(p.input).stable).map((p) => p.id)).toEqual([
    'toll-etc',
    'parking-exit-manual',
  ])
  const old = {
    name: '<strong>Test</strong>',
    model: 'MMk(c=2)',
    lambda: 650,
    mu: 450,
    k: 2,
    unitType: 'car',
    Wq_sec: -222,
  }
  const [v] = legacy([old])
  expect(v.name).toBe(old.name)
  expect(v.input).not.toHaveProperty('Wq_sec')
  close(run(v.input).Wq, 8.72258, 5e-6)
  const [critical] = legacy([{ ...old, model: 'MMk', k: 1, mu: 367, lambda: 367 }])
  expect(critical.input.enteredRate).toBe(367)
  expect(run(critical.input).stable).toBe(false)
  expect(quickSchema.safeParse({ ...critical.input, service: 10 }).success).toBe(false)
  for (const bad of [{ model: 'bad' }, { k: 1 }, { mu: null }, { unitType: undefined }])
    expect(() => legacy([old, { ...old, ...bad }])).toThrow()
})
