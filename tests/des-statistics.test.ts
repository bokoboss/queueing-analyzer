import { readFileSync } from 'node:fs'
import { performance } from 'node:perf_hooks'
import { cpus } from 'node:os'
import { describe, it, expect } from 'vitest'
import { exampleDes, simulate } from '../src/des'
import { execute } from '../src/des/engine'
import { summarize } from '../src/des/metrics'

const oracle = JSON.parse(readFileSync('tests/des_oracle.json', 'utf-8')) as {
  n: number
  risk: number
  mean: number
  sd: number
  matches: { ms: number[]; exceed: number }[]
}

describe('S01 · prespecified independent benchmarks (docs/DES.md)', () => {
  for (const [model, lanes, rate, service, wq, lq] of [
    ['M/M/1', 1, 300, 'exponential', 16, 4 / 3],
    ['M/D/1', 1, 300, 'constant', 8, 2 / 3],
    ['M/M/2', 2, 650, 'exponential', (1.5749103942652332 * 3600) / 650, 1.5749103942652332],
  ] as const) {
    it(model + ' · mean wait and queue length', { timeout: 120000 }, () => {
      const d = exampleDes()
      d.arrival.kind = 'poisson'
      d.arrival.rate = rate
      d.service.kind = service
      d.lanes = lanes
      d.warmup = 3600
      d.duration = 28800
      d.drain = 7200
      d.replications = 60
      const start = performance.now()
      const r = simulate(d, 'S01')
      const q = r.summaries.reduce((s, v) => s + v.meanQ, 0) / d.replications
      const wait = r.statistics.meanWait!
      console.info(
        JSON.stringify({
          model,
          meanWait: wait,
          targetWait: wq,
          diffWait: wait - wq,
          ci: r.statistics.waitCI,
          meanQ: q,
          targetQ: lq,
          diffQ: q - lq,
          ms: performance.now() - start,
          peakRssKB: process.resourceUsage().maxRSS,
        }),
      )
      expect(r.summaries.every((x) => x.censored === 0)).toBe(true)
      expect(Math.abs(wait - wq) / wq).toBeLessThanOrEqual(0.08)
      expect(Math.abs(q - lq) / lq).toBeLessThanOrEqual(0.08)
    })
  }

  it('100 matched timestamp datasets from independent NumPy interval union', { timeout: 30000 }, () => {
    const d = exampleDes()
    d.arrival.kind = 'observed'
    expect(oracle.matches.length).toBe(100)
    for (const row of oracle.matches) {
      d.arrival.times = row.ms.map((t) => t / 1000)
      const { summary } = summarize(d, execute(d, 'matched', 1, false), false)
      expect(Math.round(summary.exceed * 1000)).toBe(row.exceed)
      expect(summary.censored).toBe(0)
    }
  })

  it('10,000 independent fixed-count runs vs NumPy stream, prespecified 4 SE', { timeout: 180000 }, () => {
    const d = exampleDes()
    d.arrival.kind = 'fixed'
    d.replications = 10000
    const start = performance.now()
    const r = simulate(d, 'MC')
    const { risk, wilson, p95CI, meanExceed, peak } = r.statistics
    const n = d.replications
    const variance = r.summaries.reduce((s, x) => s + (x.exceed - meanExceed) ** 2, 0) / (n - 1)
    const seMean = Math.sqrt(oracle.sd ** 2 / oracle.n + variance / n)
    const seRisk = Math.sqrt((oracle.risk * (1 - oracle.risk)) / oracle.n + (risk! * (1 - risk!)) / n)
    console.info(
      JSON.stringify({
        meanExceed,
        risk,
        wilson,
        peak,
        p95CI,
        referenceMean: oracle.mean,
        referenceRisk: oracle.risk,
        seMean,
        seRisk,
        cpu: cpus()[0].model,
        node: process.version,
        ms: performance.now() - start,
        peakRssKB: process.resourceUsage().maxRSS,
      }),
    )
    expect(n).toBe(oracle.n)
    expect(Math.abs(risk! - oracle.risk)).toBeLessThan(4 * seRisk)
    expect(Math.abs(meanExceed - oracle.mean)).toBeLessThan(4 * seMean)
  })
})
