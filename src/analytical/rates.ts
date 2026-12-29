import type { QuickInput } from './schema'

// The JSON decimal is the input contract. Comparing binary64 products directly
// would certify 0.3 < 3 × 0.1, or change the answer when splitting that stream.
function decimal(value: number) {
  const [s, exponent] = value.toString().split('e')
  const [whole, fraction = ''] = s.split('.')
  const power = Number(exponent ?? 0) - fraction.length
  const digits = BigInt(whole + fraction)
  return power >= 0 ? { n: digits * 10n ** BigInt(power), d: 1n } : { n: digits, d: 10n ** BigInt(-power) }
}

// Preserve cancellation in the input integers before converting the difference
// to a floating-point rate. No BigInts escape the engine into the project JSON.
const scale = 10n ** 72n
function divide(n: bigint, d: bigint) {
  return Number(String((n * scale) / d) + 'e-72')
}

export function scaledRate(rate: number, percent: number) {
  const x = decimal(rate)
  return divide(x.n * BigInt(percent), x.d * 100n)
}

export function rates(x: QuickInput) {
  const a = decimal(x.lambda)
  const s = decimal(x.service)
  const service = x.enteredRate == null ? { n: s.d * 3600n, d: s.n } : decimal(x.enteredRate)
  const servers = BigInt(x.c)
  const split = x.independent ? servers : 1n
  const offered = a.n * service.d
  const denominator = a.d * service.d
  const total = servers * service.n * a.d
  const totalCapacity = divide(total, denominator)
  // Copying the displayed full-precision capacity (e.g. 3600/11) back as the
  // demand must also be critical when its decimal expansion is nonterminating.
  const nominal = totalCapacity === x.lambda ? offered : total
  const net = nominal - offered
  return {
    offered,
    nominal,
    lambda: divide(a.n, a.d * split),
    mu: x.enteredRate ?? 3600 / x.service,
    capacity: divide(total, denominator * split),
    totalCapacity,
    rho: divide(offered, nominal),
    slack: divide(net, nominal),
    spare: divide(net, denominator * split),
  }
}
export type Rates = ReturnType<typeof rates>

// Resolve a CDF boundary within binary64 rounding distance of the requested
// percentile. Center at a mode so recurrences work away from the largest weight.
// Without K, n lies in the finite head and the geometric remainder is exact.
export function reachesLevel(load: Rates, c: number, n: number, p: number, K?: number) {
  const { offered, nominal } = load
  const pct = BigInt(Math.round(100 * p))
  if (!offered) return true
  if (c === 1 && K == null && n === 0) return 100n * (nominal - offered) >= pct * nominal
  if (c === 1 && offered === nominal && K != null) return 100n * BigInt(n + 1) >= pct * BigInt(K + 1)
  const work = offered * BigInt(c)
  const last = K ?? c - 1
  const mode = offered >= nominal ? last : Number(work / nominal)
  let total = scale
  let lower = n >= mode ? scale : 0n
  let weight = scale
  for (let i = mode; i > 0 && weight; i--) {
    weight = (weight * BigInt(Math.min(i, c)) * nominal) / work
    total += weight
    if (i <= n + 1) lower += weight
  }
  weight = scale
  for (let i = mode + 1; i <= last && weight; i++) {
    weight = (weight * work) / (BigInt(Math.min(i, c)) * nominal)
    total += weight
    if (i <= n) lower += weight
  }
  if (K == null) total += (weight * offered) / (nominal - offered)
  // An integer division loses less than one fixed-point unit. The guard covers
  // a triangular sum of those errors over both monotone finite recurrences.
  const guard = 100n * BigInt(last + 1) ** 2n
  return 100n * lower + guard >= pct * total
}

// For a very long geometric tail even one binary64 ulp in log(C) can move the
// returned integer percentile. Recheck only ambiguous cut points with a scaled
// (72 decimal place) Erlang recurrence and repeated squaring.
export function geometricCutoff({ offered, nominal }: Rates, c: number, p: number, candidate: number) {
  const a = offered * BigInt(c)
  let b = scale
  for (let i = 1; i <= c; i++) {
    const ab = a * b
    b = (scale * ab) / (BigInt(i) * nominal * scale + ab)
  }
  const delay = (nominal * b * scale) / ((nominal - offered) * scale + offered * b)
  const target = (scale * BigInt(Math.round(100 * (1 - p)))) / 100n
  const above = (n: number) => {
    let power = n + 1 - c
    let factor = (offered * scale) / nominal
    let tail = delay
    while (power > 0) {
      if (power % 2) tail = (tail * factor) / scale
      factor = (factor * factor) / scale
      power = Math.floor(power / 2)
    }
    return tail > target
  }
  let n = candidate
  while (n > c - 1 && !above(n - 1)) n--
  while (Number.isSafeInteger(n) && above(n)) n++
  return n
}
