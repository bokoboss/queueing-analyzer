import { stream, streams } from './random'
import type { DesInput, Period } from './types'

export const tick = (seconds: number) => Math.round(seconds * 1000) || 0
export const seconds = (ticks: number) => ticks / 1000
export const limit = 250000
export const laneBudget = 1500000

export interface ArrivalItem {
  t: number
  initial: boolean
  classId?: string
  lane?: number
  remaining?: number
}

/** Number of complete or partial platoons represented at integer ticks.
 *  Offset is the first group start at t>=0. A pre-period extends the same
 *  sequence backwards and can leave an unfinished platoon crossing t=0.
 */
function platoonSchedule(input: DesInput) {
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

export function arrivals(input: DesInput, seed: number): ArrivalItem[] {
  const { arrival: a } = input
  const start = -tick(input.warmup) || 0
  const end = tick(input.duration)
  const items: ArrivalItem[] = []
  function add(item: ArrivalItem) {
    if (items.length >= limit || (items.length + 1) * input.lanes > laneBudget) {
      throw new RangeError('DES_RUN_SIZE_LIMIT')
    }
    items.push(item)
  }
  // Initial in-service jobs precede waiting vehicles even when input order is mixed.
  for (const v of input.initial) if (v.remaining != null) add({ ...v, t: start, initial: true })
  for (const v of input.initial) if (v.remaining == null) add({ ...v, t: start, initial: true })
  for (let i = 0; i < input.initialQueue; i++) add({ t: start, initial: true })

  function generate(p: Period, index: number, type = streams.arrivals) {
    const from = tick(p.start)
    const length = tick(p.end) - from
    const expected = p.unit === 'count' ? p.value : (p.value * length) / 3600000
    if (!expected) return
    const random = stream(seed, type, index)
    // Quantise each absolute offset once, holding a draw inside its original interval.
    const emit = (offset: number) =>
      add({
        t: from + Math.min(length - 1, Math.round(offset)),
        initial: false,
      })
    if (p.kind === 'poisson') {
      let offset = 0
      for (;;) {
        offset += (-Math.log(random()) * length) / expected
        if (offset >= length) break
        emit(offset)
      }
    } else {
      for (let i = 0; i < expected; i++) emit(length * (p.kind === 'fixed' ? random() : i / expected))
    }
  }

  if (a.kind === 'observed') {
    a.times.forEach((s, i) => add({ t: tick(s), initial: false, classId: a.classIds[i] }))
  } else if (a.kind === 'profile') {
    a.periods.forEach((p, i) => generate(p, i))
  } else if (a.kind === 'platoon') {
    const { cycle, spacing, offset, first, stop } = platoonSchedule(input)
    for (let i = first; i < stop; i++) {
      const base = offset + i * cycle
      for (let j = 0; j < a.group; j++) {
        const t = base + spacing * j
        if (t >= end) break
        if (t >= start) add({ t, initial: false })
      }
    }
    if (a.backgroundRate) {
      generate(
        { kind: 'poisson', start: seconds(start), end: seconds(end), value: a.backgroundRate, unit: 'rate' },
        0,
        streams.background,
      )
    }
  } else if (a.kind === 'fixed') {
    if (start < 0)
      generate(
        {
          kind: 'fixed',
          start: seconds(start),
          end: 0,
          value: Math.round((a.count * -start) / end),
          unit: 'count',
        },
        1,
      )
    generate({ kind: 'fixed', start: 0, end: seconds(end), value: a.count, unit: 'count' }, 0)
  } else if (a.kind === 'constant') {
    if (start < 0 && a.rate > 0) {
      for (let i = 1; i * 3600000 <= -start * a.rate; i++)
        add({
          t: -Math.round((i * 3600000) / a.rate),
          initial: false,
        })
    }
    generate({ kind: 'constant', start: 0, end: seconds(end), value: a.rate, unit: 'rate' }, 0)
  } else {
    generate({ kind: 'poisson', start: seconds(start), end: seconds(end), value: a.rate, unit: 'rate' }, 0)
  }
  return items.sort((x, y) => x.t - y.t)
}
