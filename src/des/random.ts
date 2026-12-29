import type { Component, DesInput, Service, VehicleClass } from './types'
import { platoonSize } from './clock'

export const RNG_NAME = 'xoshiro128**/1.1 · QA stream v1'
export const streams = { arrivals: 1, background: 2, vehicle: 3, split: 4, service: 5, bootstrap: 6 }
export type Random = () => number

// 32-bit bijective finalizer. Seeds and IDs are indexes, independent of dispatch order.
function mix(x: number) {
  x = Math.imul(x ^ (x >>> 16), 0x7feb352d)
  x = Math.imul(x ^ (x >>> 15), 0x846ca68b)
  return (x ^ (x >>> 16)) >>> 0
}

export function seedFor(input: DesInput, replication: number) {
  const phase = input.phase === 'pilot' ? 0x80000000 : 0
  return mix(input.seed ^ mix(phase | replication))
}

function rotate(n: number, k: number) {
  return (n << k) | (n >>> (32 - k))
}

// xoshiro128** 1.1, Blackman & Vigna. Four nonzero-in-aggregate state words.
// Map uint32 values to midpoints of (0,1) for log and inverse-CDF sampling.
export function stream(seed: number, type: number, id = 0): Random {
  const key = mix(type + 0x9e3779b9)
  let a = mix(seed + key)
  let b = mix(mix(id ^ key) + seed)
  let c = mix(mix(a ^ id) + key + 0x85ebca6b)
  let d = mix(b + type + 0x27d4eb2f)
  if (!(a | b | c | d)) d = 1
  return () => {
    const x = Math.imul(rotate(Math.imul(b, 5), 7), 9) >>> 0
    const t = b << 9
    c ^= a
    d ^= b
    b ^= c
    a ^= d
    c ^= t
    d = rotate(d, 11)
    return (x + 0.5) / 4294967296
  }
}

function normal(random: Random) {
  return Math.sqrt(-2 * Math.log(random())) * Math.cos(2 * Math.PI * random())
}

// Marsaglia-Tsang for k >= 1, Gamma(k) = Gamma(k+1) U^(1/k) for k < 1.
function gamma(k: number, random: Random): number {
  if (k < 1) return gamma(k + 1, random) * Math.pow(random(), 1 / k)
  const d = k - 1 / 3
  const c = 1 / Math.sqrt(9 * d)
  for (;;) {
    const x = normal(random)
    const root = 1 + c * x
    if (root <= 0) continue
    const v = root ** 3
    const u = random()
    if (u < 1 - 0.0331 * x ** 4 || Math.log(u) < 0.5 * x ** 2 + d * (1 - v + Math.log(v))) {
      return d * v
    }
  }
}

export interface Moments {
  mean: number
  sd: number
  parameters: Record<string, number>
}

export function serviceMoments(s: Service | Component): Moments {
  const { mean, sd, min: a, max: b, mode: m } = s
  switch (s.kind) {
    case 'constant':
      return { mean, sd: 0, parameters: { mean } }
    case 'exponential':
      return { mean, sd: mean, parameters: { ratePerSecond: 1 / mean } }
    case 'uniform':
      return { mean: (a + b) / 2, sd: (b - a) / Math.sqrt(12), parameters: { a, b } }
    case 'triangular':
      return {
        mean: (a + b + m) / 3,
        sd: Math.sqrt(((a - b) ** 2 + (b - m) ** 2 + (m - a) ** 2) / 36),
        parameters: { a, b, m },
      }
    case 'lognormal': {
      const variance = Math.log1p((sd / mean) ** 2)
      return { mean, sd, parameters: { muLog: Math.log(mean) - variance / 2, sigmaLog: Math.sqrt(variance) } }
    }
    case 'gamma':
      return { mean, sd, parameters: { shape: (mean / sd) ** 2, scale: sd ** 2 / mean } }
    case 'mixture':
    case 'empirical': {
      const items =
        s.kind === 'mixture' && s.components.length
          ? s.components.map(serviceMoments)
          : s.values.map((value) => ({ mean: value, sd: 0 }))
      const w = s.weights.length ? s.weights : items.map(() => 1)
      const total = w.reduce((sum, x) => sum + x, 0)
      // Identical observations (e.g. three 0.1 s values) have zero
      // between-component variance even when floating sums drift by an ulp.
      const sameMean = items.length > 0 && items.every((item) => item.mean === items[0].mean)
      const average = sameMean
        ? items[0].mean
        : items.reduce((sum, item, i) => sum + w[i] * item.mean, 0) / total
      const variance =
        items.reduce((sum, item, i) => sum + w[i] * ((item.mean - average) ** 2 + item.sd ** 2), 0) / total
      return { mean: average, sd: Math.sqrt(variance), parameters: { items: items.length, weightSum: total } }
    }
  }
}

export function choose(weights: number[]) {
  let total = 0
  const sums = weights.map((w) => (total += w))
  return (u: number) => {
    const x = u * total
    let lo = 0
    let hi = sums.length - 1
    while (lo < hi) {
      const mid = (lo + hi) >>> 1
      if (x < sums[mid]) hi = mid
      else lo = mid + 1
    }
    return lo
  }
}

export type Sampler = (random: Random) => number
export function sampler(s: Service | Component): Sampler {
  const { mean, min: a, max: b, mode: m } = s
  switch (s.kind) {
    case 'constant':
      return () => mean
    case 'exponential':
      return (random) => -mean * Math.log(random())
    case 'uniform':
      return (random) => a + random() * (b - a)
    case 'triangular':
      return (random) => {
        const u = random()
        return u * (b - a) < m - a
          ? a + Math.sqrt(u * (b - a) * (m - a))
          : b - Math.sqrt((1 - u) * (b - a) * (b - m))
      }
    case 'lognormal': {
      const { muLog, sigmaLog } = serviceMoments(s).parameters
      return (random) => Math.exp(muLog + normal(random) * sigmaLog)
    }
    case 'gamma': {
      const { shape, scale } = serviceMoments(s).parameters
      return (random) => scale * gamma(shape, random)
    }
    case 'mixture':
    case 'empirical': {
      const index = choose(s.weights.length ? s.weights : s.values.map(() => 1))
      if (s.kind === 'mixture' && s.components.length) {
        const components = s.components.map(sampler)
        return (random) => components[index(random())](random)
      }
      return (random) => s.values[index(random())]
    }
  }
}

export function serviceFor(d: DesInput, spec: DesInput['laneSpecs'][number] | undefined, c: VehicleClass) {
  const byClass = spec?.byClass
  return (
    (byClass && Object.hasOwn(byClass, c.id) ? byClass[c.id] : null) ??
    c.service ??
    spec?.service ??
    d.service
  )
}

export function stochastic(d: DesInput) {
  const { arrival: a } = d
  if (
    (a.kind === 'poisson' && a.rate > 0) ||
    (a.kind === 'fixed' && a.count > 0) ||
    (a.kind === 'platoon' && a.backgroundRate > 0) ||
    (a.kind === 'profile' && a.periods.some((p) => p.kind !== 'constant' && p.value > 0))
  )
    return true
  const classIds = new Set<string>()
  const assigned = new Set<string>()
  for (const v of d.initial) {
    if (v.remaining != null) continue
    if (v.lane == null) {
      classIds.add(v.classId)
      continue
    }
    // A preassigned waiter uses no split draw and cannot reach another lane.
    const pair = v.lane + '/' + v.classId
    if (assigned.has(pair)) continue
    assigned.add(pair)
    const lane = d.laneSpecs.find((l) => l.lane === v.lane)
    const vehicleClass = d.classes.find((c) => c.id === v.classId)!
    if (serviceMoments(serviceFor(d, lane, vehicleClass)).sd > 0) return true
  }
  const generated =
    a.kind === 'observed'
      ? a.times.length > 0
      : a.kind === 'profile'
        ? a.periods.some((p) => p.value > 0)
        : a.kind === 'platoon'
          ? platoonSize(d) > 0
          : a.kind === 'fixed'
            ? a.count > 0
            : a.rate > 0
  if (a.kind === 'observed') for (const id of a.classIds) classIds.add(id)
  const unclassified = d.initialQueue > 0 || (generated && !(a.kind === 'observed' && a.classIds.length))
  if (unclassified && d.classes.length > 1) return true
  for (const c of d.classes)
    if (unclassified || classIds.has(c.id)) {
      let available = 0
      for (let i = 1; i <= d.lanes; i++) {
        const lane = d.laneSpecs.find((l) => l.lane === i)
        if (lane?.allowed && !lane.allowed.includes(c.id)) continue
        if (serviceMoments(serviceFor(d, lane, c)).sd > 0) return true
        if (++available > 1 && d.queue === 'split') return true
      }
    }
  return false
}
