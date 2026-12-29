import type { DesInput, Period } from './types'
import { roundProduct } from '../decimal'

export const tick = (seconds: number) => roundProduct(seconds, 1000) || 0
export const seconds = (ticks: number) => ticks / 1000

// Keep the next integer crossing of integrated demand across consecutive
// deterministic rate rows. Using rate × milliseconds avoids repeatedly
// accumulating fractions of a vehicle when a profile is subdivided.
export function profileClock() {
  const vehicle = 3600000
  let integrated = 0
  let error = 0
  let emitted = 0
  let carry = 0
  return (p: Period) => {
    const length = tick(p.end) - tick(p.start)
    if (p.kind !== 'constant' || p.unit !== 'rate') {
      carry = integrated = error = emitted = 0
      return { first: 0, count: p.unit === 'count' ? p.value : (p.value * length) / vehicle }
    }
    const first = carry
    // Compensate addition error when many short rows use a fractional rate.
    const increment = p.value * length - error
    const next = integrated + increment
    error = next - integrated - increment
    integrated = next
    const nearest = Math.round(next / vehicle) * vehicle
    // Do not create an extra arrival at a floating-point boundary.
    const demand = Math.abs(next - nearest) <= 8 * Number.EPSILON * next ? nearest : next
    const total = Math.ceil(demand / vehicle)
    const count = total - emitted
    emitted = total
    carry = emitted * vehicle - demand
    return { first, count }
  }
}

/** Number of complete or partial platoons represented at integer ticks.
 *  Offset is the first group start at t>=0. A pre-period extends the same
 *  sequence backwards and can leave an unfinished platoon crossing t=0.
 */
export function platoonSchedule(input: DesInput) {
  const a = input.arrival
  const start = -tick(input.warmup)
  const end = tick(input.duration)
  const offset = tick(a.offset)
  const cycle = tick(a.cycle)
  const spacing = tick(a.spacing)
  const first = start === 0 ? 0 : Math.ceil((start - offset - (a.group - 1) * spacing) / cycle)
  const stop = Math.ceil((end - offset) / cycle)
  return { start, end, offset, cycle, spacing, first, stop }
}

export function platoonSize(input: DesInput) {
  const { start, end, offset, cycle, spacing, first, stop } = platoonSchedule(input)
  const group = input.arrival.group
  if (first >= stop) return 0
  let size = (stop - first) * group
  if (spacing > 0) {
    size -= Math.max(0, Math.ceil((start - offset - first * cycle) / spacing))
    size -= Math.max(0, group - Math.ceil((end - offset - (stop - 1) * cycle) / spacing))
  }
  return size
}
