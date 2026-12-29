import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import { analyze, exampleQuick, legacy, presets, sensitivity, type QuickInput } from '../src/analytical'

function run(patch: Partial<QuickInput>) {
  return analyze({ ...exampleQuick(), ...patch }, 'independent-review')
}

// Independent finite oracle. Give every weight the common integer denominator
// ∏ min(j,c)μ. No logarithms, floating-point normalizer or geometric shortcuts.
function finiteOracle(lambda: number, mu: number, c: number, K: number) {
  const death = (n: number) => BigInt(Math.min(n, c) * mu)
  let base = 1n
  for (let n = 1; n <= K; n++) base *= death(n)
  const w = [base]
  for (let n = 1; n <= K; n++) w.push((w[n - 1] * BigInt(lambda)) / death(n))
  const sum = (w: bigint[]) => w.reduce((s, v) => s + v, 0n)
  const total = sum(w)
  const accepted = total - w[K]
  const waiting = sum(w.map((x, n) => x * BigInt(Math.max(n - c, 0))))
  const busy = sum(w.map((x, n) => x * BigInt(Math.min(c, n))))
  const ratio = (num: bigint, den = total) => Number(num) / Number(den)
  return {
    Lq: ratio(waiting),
    L: ratio(waiting + busy),
    wait: ratio(sum(w.slice(c, K)), accepted),
    Wq: ratio(3600n * waiting, BigInt(lambda) * accepted),
    throughput: ratio(BigInt(mu) * busy),
    pn: w.map((v) => ratio(v)),
    quantiles: [50, 85, 95, 99].map((pct) =>
      w.findIndex((_, n) => 100n * sum(w.slice(0, n + 1)) >= BigInt(pct) * total),
    ),
  }
}

test.each([
  [500, 500, 1, 9],
  [1560, 90, 13, 54],
  [4800, 600, 8, 8],
  [650, 450, 2, 40],
  [5, 7, 4, 19],
])('finite exact-integer oracle λ=%i μ=%i c=%i K=%i', (lambda, mu, c, K) => {
  const r = run({ model: 'M/M/c/K', c, K, lambda, service: 3600 / mu, enteredRate: mu })
  const expected = finiteOracle(lambda, mu, c, K)
  expect(r.Lq).toBeCloseTo(expected.Lq, 10)
  expect(r.L).toBeCloseTo(expected.L, 10)
  expect(r.Wq).toBeCloseTo(expected.Wq, 9)
  expect(r.Pwait).toBeCloseTo(expected.wait, 12)
  expect(r.throughput).toBeCloseTo(expected.throughput, 9)
  expect(r.quantiles.map((q) => q.N)).toEqual(expected.quantiles)
  r.pn.forEach((v, i) => expect(v).toBeCloseTo(expected.pn[i], 12))
})

test('decimal equality is critical for shared lanes, split lanes and both service unit inputs', () => {
  for (const independent of [true, false])
    for (const enteredRate of [undefined, 0.1]) {
      const input = { model: 'M/M/c' as const, c: 3, lambda: 0.3, service: 36000, independent, enteredRate }
      const exact = run(input)
      expect(exact.rho).toBe(1)
      expect(exact.stable).toBe(false)
      expect(exact.Wq).toBeNull()
      expect(exact.trace.find((s) => s.metricId === 'spare')?.rawValue).toBe(0)
      const less = run({ ...input, lambda: 0.29999999999999993 })
      expect(less.stable).toBe(true)
      // Python float(Decimal("7e-17") / 3) rounds once. JS 7e-17 / 3 first
      // rounds 7e-17 to binary64 and gives the adjacent (one ulp higher) value.
      expect(less.trace.find((s) => s.metricId === 'spare')?.rawValue).toBe(
        independent ? 2.3333333333333332e-17 : 7e-17,
      )
      expect(run({ ...input, lambda: 0.30000000000000004 }).stable).toBe(false)
    }
  expect(run({ service: 11, lambda: 3600 / 11 }).stable).toBe(false)
  const [old] = legacy([
    { name: 'split', model: 'MMk(c=3)', k: 3, lambda: 0.3, mu: 0.1, unitType: 'person', Wq_sec: 5 },
  ])
  expect(run(old.input).stable).toBe(false)
})

test('critical and zero-demand sensitivity uses the entered service rate without a reciprocal round trip', () => {
  const rows = sensitivity({ ...exampleQuick(), service: 3600 / 367, enteredRate: 367, lambda: 0 })
  expect(rows[0].map((x) => x.input.lambda)).toEqual([
    0, 36.7, 91.75, 183.5, 275.25, 330.3, 367, 403.7, 440.4,
  ])
  expect(rows[0][6].state).toBe('unstable')
  expect(rows[1][6].state).toBe('ok')
  const finite = sensitivity({ ...exampleQuick(), model: 'M/M/1/K', K: 2 })
  expect(finite[1].every((x) => x.state === 'ok')).toBe(true)
  expect(finite[2].every((x) => x.state === 'invalid')).toBe(true)
  const independent = sensitivity({
    ...exampleQuick(),
    model: 'M/M/c',
    c: 3,
    independent: true,
    service: 36000,
    lambda: 0.3,
  })
  expect(independent[2].find((x) => x.input.lambda === 0.3)?.state).toBe('unstable')
  expect(independent[3].find((x) => x.input.lambda === 0.3)?.state).toBe('ok')
})

test('near-saturation wait and very large geometric quantiles agree with 60-digit Decimal reference', () => {
  // Independent Decimal expression: ceil( ln(1-p) / ln(lambda/450) ) - 1.
  const near = run({ lambda: 449.99999999999 })
  expect(near.Wq).toBe(359999999999992)
  expect(near.quantiles.map((q) => q.N)).toEqual([
    31191623125197, 85370399319863, 134807952309928, 207232658369461,
  ])
  const closer = run({ lambda: 449.99999999999994 })
  expect(closer.quantiles).toEqual([{ p: 0.5, N: 5198603854199589, Q: 5198603854199588 }])
  expect(closer.warnings).toContain('QUANTILE_RANGE_EXCEEDED')
})

test('quantiles distinguish an actual CDF tie and a probability just below the threshold', () => {
  expect(run({ lambda: 225 }).quantiles[0].N).toBe(0)
  expect(run({ lambda: 225.00000000000003 }).quantiles[0].N).toBe(1)
  expect(run({ lambda: 22.500000000000004 }).quantiles[2].N).toBe(1)
  for (const model of ['M/D/1', 'M/G/1'] as const) {
    expect(run({ model, lambda: 22.5 }).quantiles[2].N).toBe(0)
    expect(run({ model, lambda: 22.500000000000004 }).quantiles[2].N).toBe(1)
  }
  for (const K of [1, 5, 19, 97, 99, 999]) {
    const tie = run({ model: 'M/M/1/K', lambda: 450, K })
    expect(tie.quantiles.map((q) => q.N)).toEqual(
      [50, 85, 95, 99].map((p) => Math.ceil((p * (K + 1)) / 100) - 1),
    )
    expect(run({ model: 'M/M/1/K', lambda: 450.000000000001, K }).quantiles[0].N).toBe((K + 1) / 2)
    expect(run({ model: 'M/M/1/K', lambda: 449.99999999999994, K }).quantiles[0].N).toBe((K - 1) / 2)
  }
})

test('trace covers each chart state and quantile neighbors without changing serialized data types', () => {
  for (const model of ['M/M/1', 'M/M/c', 'M/D/1', 'M/M/c/K'] as const) {
    const r = run({ model, c: model.includes('/c') ? 3 : 1, K: 20, lambda: 390 })
    const byId = new Map(r.trace.map((s) => [s.metricId, s]))
    for (const id of ['pn', 'pq'] as const) {
      r[id].forEach((value, i) => expect(byId.get(id + '.' + i)?.rawValue).toBe(value))
    }
    expect(byId.get('pn')?.rawValue).toBe(r.tail)
    expect(byId.get('pq')?.rawValue).toBe(r.qTail)
    for (const q of r.quantiles) {
      const witness = byId.get('N' + Math.round(q.p * 100))!.operands
      expect(witness.previousCdf).toBeLessThan(q.p)
      expect(witness.cdf).toBeGreaterThanOrEqual(q.p)
    }
    expect(JSON.parse(JSON.stringify(r))).toEqual(r)
    expect(structuredClone(r)).toEqual(r)
  }
})

test('legacy preset rates, units, lane counts and models match the archived source', () => {
  const source = readFileSync('legacy/index.html', 'utf8')
  const parsed = [
    ...source.matchAll(
      /'([^']+)':\s+\{ lambda: (\d+), k: (\d+), rate: (\d+), unit: 'unit_per_hr', model: '(MMk|MD1)'/g,
    ),
  ]
  expect(parsed).toHaveLength(8)
  for (const [, id, a, c, mu, model] of parsed) {
    const original = presets.find((p) => p.id === id)!.input
    expect(original).toMatchObject({
      lambda: +a,
      c: +c,
      service: 3600 / +mu,
      enteredRate: +mu,
      model: model === 'MD1' ? 'M/D/1' : +c > 1 ? 'M/M/c' : 'M/M/1',
      unit: ['bank-teller', 'coffee-shop'].includes(id) ? 'person' : 'veh',
    })
  }
})
