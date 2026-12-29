import { seedFor, stochastic, stream, streams } from './random'
import type { CI, DesInput, Percentiles, Statistics, Summary } from './types'

export const z95 = 1.959963984540054
export const bootstrapSize = 1000

/** Each observation is [value, weight]. Integer weights are counts or elapsed ms. */
export function percentiles(data: [number, number][]): Percentiles {
  if (!data.length) throw new Error('EMPTY_PERCENTILE_POPULATION')
  data.sort((a, b) => a[0] - b[0])
  const total = data.reduce((sum, [, weight]) => sum + weight, 0)
  let i = 0
  let cumulative = data[0][1]
  function q(p: number) {
    while (100 * cumulative < p * total) cumulative += data[++i][1]
    return data[i][0]
  }
  return { p50: q(50), p85: q(85), p95: q(95), p99: q(99) }
}

export function wilson(hits: number, runs: number): CI {
  const p = hits / runs
  const z2 = z95 * z95
  const center = (hits + z2 / 2) / (runs + z2)
  const half = (z95 * Math.sqrt(runs * p * (1 - p) + z2 / 4)) / (runs + z2)
  return [hits ? Math.max(0, center - half) : 0, hits === runs ? 1 : Math.min(1, center + half)]
}

// Resample whole independent replications, not vehicles. Counting frequency in
// the sorted list avoids re-sorting each bootstrap replicate.
function bootstrap(d: DesInput, rows: Summary[], completeWaits: boolean) {
  const n = rows.length
  const sorted = [...rows].sort((a, b) => a.peakM - b.peakM)
  const frequency = new Uint32Array(n)
  const random = stream(seedFor(d, 0), streams.bootstrap)
  const peaks: number[] = []
  const waits: number[] = []
  for (let k = 0; k < bootstrapSize; k++) {
    frequency.fill(0)
    let sum = 0
    for (let i = 0; i < n; i++) {
      const index = Math.floor(n * random())
      frequency[index]++
      if (completeWaits) sum += sorted[index].meanWait!
    }
    let index = 0
    let count = frequency[0]
    while (100 * count < 95 * n) count += frequency[++index]
    peaks.push(sorted[index].peakM)
    if (completeWaits) waits.push(sum / n)
  }
  const bounds = (data: number[]): CI => {
    data.sort((a, b) => a - b)
    return [data[Math.ceil(bootstrapSize * 0.025) - 1], data[Math.ceil(bootstrapSize * 0.975) - 1]]
  }
  return { p95CI: bounds(peaks), waitCI: completeWaits ? bounds(waits) : null }
}

export function aggregate(d: DesInput, rows: Summary[]): Statistics {
  const runs = rows.length
  const hits = rows.filter((s) => s.exceed > 0).length
  const random = stochastic(d)
  const ci = random ? wilson(hits, runs) : null
  const completeWaits = rows.every((s) => s.meanWait != null)
  const estimates = random && runs > 1 ? bootstrap(d, rows, completeWaits) : { p95CI: null, waitCI: null }
  const center = (hits + z95 ** 2 / 2) / (runs + z95 ** 2)
  const pilot = Math.ceil((z95 ** 2 * center * (1 - center)) / d.precision ** 2)
  return {
    random,
    runs,
    hits,
    risk: random ? hits / runs : null,
    wilson: ci,
    precision: ci ? (ci[1] - ci[0]) / 2 : null,
    suggestedRuns: random && d.phase === 'pilot' ? Math.max(d.minRuns, pilot) : null,
    peak: percentiles(rows.map((s) => [s.peakM, 1])),
    maxPeak: rows.reduce((v, s) => Math.max(v, s.peakM), 0),
    meanExceed: rows.reduce((sum, s) => sum + s.exceed, 0) / runs,
    meanFraction: rows.reduce((sum, s) => sum + s.fraction, 0) / runs,
    meanWait: completeWaits ? rows.reduce((sum, s) => sum + s.meanWait!, 0) / runs : null,
    ...estimates,
  }
}
