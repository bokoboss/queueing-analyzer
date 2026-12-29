// The decimal recorded in JSON is the input contract, including exponent notation.
export function decimal(value: number) {
  const [s, exponent] = value.toString().split('e')
  const [whole, fraction = ''] = s.split('.')
  const power = Number(exponent ?? 0) - fraction.length
  const digits = BigInt(whole + fraction)
  return power >= 0 ? { n: digits * 10n ** BigInt(power), d: 1n } : { n: digits, d: 10n ** BigInt(-power) }
}

/** Multiply by an integer and round once to nearest, breaking ties toward +infinity. */
export function roundProduct(value: number, factor: number) {
  const scaled = value * factor
  // Keep ordinary timestamps cheap. Resolve possible ties with exact decimal
  // arithmetic so values just above and just below a half-unit remain distinct.
  const nearest = Math.round(scaled)
  if (!Number.isFinite(scaled) || 0.5 - Math.abs(scaled - nearest) > 2 * Number.EPSILON * Math.abs(scaled))
    return nearest
  const { n, d } = decimal(value)
  const product = n * BigInt(factor)
  const twice = 2n * (product % d)
  return Number(product / d) + (twice >= d ? 1 : twice < -d ? -1 : 0)
}
