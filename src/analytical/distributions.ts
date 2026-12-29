import type { QuickQuantile } from './schema'

export const levels = [0.5, 0.85, 0.95, 0.99]
const end = 15

// Kahan accumulation keeps small states visible when adding many probabilities.
function sum(p: number[], term: (v: number, i: number) => number = (v) => v) {
  let total = 0
  let error = 0
  for (let i = 0; i < p.length; i++) {
    const x = term(p[i], i) - error
    const next = total + x
    error = next - total - x
    total = next
  }
  return total
}

const clamp = (p: number) => Math.max(0, Math.min(1, p))

function quantile(p: number, N: number, c: number) {
  return { p, N, Q: Math.max(0, N - c) }
}

function fromCdf(masses: number[], c: number) {
  let cdf = 0
  let correction = 0
  const out: QuickQuantile[] = []
  for (let i = 0; i < masses.length && out.length < levels.length; i++) {
    const inc = masses[i] - correction
    const next = cdf + inc
    correction = next - cdf - inc
    cdf = next
    while (out.length < levels.length && cdf + 8 * Number.EPSILON >= levels[out.length])
      out.push(quantile(levels[out.length], i, c))
  }
  return out
}

// For n >= c, rates are constant. Use the direct log ratio for the entire
// geometric segment to avoid linear drift in very long, nearly uniform tails.
function stationary(lambda: number, mu: number, c: number, K: number, infinite: boolean) {
  const logWeights = [0]
  const utilization = lambda / (mu * c)
  const logRatio = utilization > 0.5 ? Math.log1p((lambda - c * mu) / (c * mu)) : Math.log(utilization)
  let shift = 0
  for (let n = 1; n <= K; n++) {
    const w = n <= c ? logWeights[n - 1] + Math.log(lambda / (mu * n)) : logWeights[c] + (n - c) * logRatio
    logWeights.push(w)
    shift = Math.max(shift, w)
  }
  const weights = logWeights.map((x, n) => Math.exp(n >= c && logRatio > 0 ? (n - K) * logRatio : x - shift))
  // Infinite support: the last weight represents the entire tail n >= c.
  const slack = (c * mu - lambda) / (c * mu)
  if (infinite) weights[c] /= slack
  const normalizer = sum(weights)
  const masses = weights.map((x) => x / normalizer)
  return { logWeights, shift, normalizer, masses, logRatio, slack }
}

export function finite(lambda: number, mu: number, c: number, K: number) {
  const { logWeights, shift, normalizer, masses } = stationary(lambda, mu, c, K, false)
  const Pblock = masses[K]
  const admitted = sum(masses, (x, n) => (n < K ? x : 0))
  const Pwait = clamp(sum(masses, (x, n) => (n >= c && n < K ? x : 0)) / admitted)
  const busy = sum(masses, (x, n) => Math.min(n, c) * x)
  const L = sum(masses, (x, n) => n * x)
  const Lq = sum(masses, (x, n) => Math.max(n - c, 0) * x)
  const throughput = lambda * admitted
  const pn = masses.slice(0, end + 1)
  const tail = clamp(sum(masses, (x, n) => (n > end ? x : 0)))
  const pq = [clamp(sum(masses.slice(0, c + 1))), ...masses.slice(c + 1, c + end + 1)]
  const qTail = clamp(sum(masses, (x, n) => (n > c + end ? x : 0)))
  return {
    logWeights,
    shift,
    normalizer,
    masses,
    busy,
    Pblock,
    Pwait,
    admitted,
    throughput,
    utilization: clamp(busy / c),
    L,
    Lq,
    pn,
    tail,
    pq,
    qTail,
    quantiles: fromCdf(masses, c),
  }
}

export function erlang(lambda: number, mu: number, c: number) {
  const a = lambda / mu
  const capacity = c * mu
  const rho = lambda / capacity
  const steps = [1]
  for (let i = 1; i <= c; i++) {
    const offered = a * steps[i - 1]
    steps.push(offered / (i + offered))
  }
  const slack = (capacity - lambda) / capacity
  const C = c === 1 ? rho : clamp(steps[c] / (slack + rho * steps[c]))
  return { C, steps }
}

export function unlimited(lambda: number, mu: number, c: number, C: number) {
  const { masses, logWeights, shift, normalizer, logRatio, slack } = stationary(lambda, mu, c, c, true)
  const head = masses.slice(0, c)
  const pn = Array.from({ length: end + 1 }, (_, n) =>
    n < c ? head[n] : C * slack * (n === c ? 1 : Math.exp((n - c) * logRatio)),
  )
  const tail =
    end < c
      ? clamp(C + sum(head, (x, n) => (n > end ? x : 0)))
      : clamp(C * Math.exp((end + 1 - c) * logRatio))
  const pq = [clamp(sum(head) + C * slack)]
  for (let q = 1; q <= end; q++) pq.push(C * slack * Math.exp(q * logRatio))
  const qTail = clamp(C * Math.exp((end + 1) * logRatio))
  const quantiles = fromCdf(head, c)
  if (C > 0) {
    // Solve P(N > n) = C rho^(n+1-c) <= 1-p for the remaining percentiles.
    for (const p of levels.slice(quantiles.length)) {
      const k = (Math.log1p(-p) - Math.log(C)) / logRatio
      const n = Math.max(c, c - 1 + Math.ceil(k - 4 * Number.EPSILON * Math.max(k, 1)))
      if (Number.isSafeInteger(n)) quantiles.push(quantile(p, n, c))
    }
  }
  return { pn, tail, pq, qTail, quantiles, logWeights, shift, normalizer, slack }
}

// M/D/1. Divide the Pollaczek–Khinchine transform by (1-z).
// a[j] = Poisson(rho) probability of j arrivals in one service, u[j] = P(A>j).
// All contributions are nonnegative, including the separate survival recursion.
export function deterministic(rho: number, slack: number) {
  const a = [Math.exp(-rho)]
  for (let n = 1; n <= 32; n++) a.push((a[n - 1] * rho) / n)
  const u = Array<number>(a.length).fill(0)
  for (let n = a.length - 2; n >= 0; n--) u[n] = u[n + 1] + a[n + 1]
  const masses = [slack]
  const survival = [rho]
  let cdf = slack
  for (let n = 1; n <= 100000 && (n <= end + 1 || cdf < 0.99 + 1e-12); n++) {
    let next = slack * (a[n] ?? 0)
    let t = 0
    if (n <= end + 1) t = slack * u[n] + sum(u, (x, j) => (j > n ? x : 0))
    for (let j = 1; j <= Math.min(n, u.length - 1); j++) {
      next += u[j] * masses[n - j]
      if (n <= end + 1) t += u[j] * survival[n - j]
    }
    masses.push(next / a[0])
    cdf += masses[n]
    if (n <= end + 1) survival.push(t / a[0])
  }
  return {
    pn: masses.slice(0, end + 1),
    tail: clamp(survival[end]),
    pq: [clamp(slack + masses[1]), ...masses.slice(2, end + 2)],
    qTail: clamp(survival[end + 1]),
    quantiles: fromCdf(masses, 1),
    a,
    u,
  }
}
