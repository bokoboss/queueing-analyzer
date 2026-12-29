import { arrivals, laneBudget, limit, platoonSize, tick } from './arrivals'
import { um } from './scheduler'
import { desBase } from './types'
import type { Component, DesInput, Service } from './types'

type Path = (string | number)[]
export const desSchema = desBase.superRefine((d, ctx) => {
  let invalid = false
  const error = (path: Path, message: string) => {
    invalid = true
    ctx.addIssue({ code: 'custom', path, message })
  }
  const from = -tick(d.warmup)
  const end = tick(d.duration)
  if (end < 1 || tick(d.arrival.cycle) < 1 || d.arrival.group < 1) return
  const ids = new Set(d.classes.map((c) => c.id))
  if (ids.size !== d.classes.length) error(['classes'], 'DUPLICATE_CLASS')
  if (d.minRuns > d.maxRuns) error(['minRuns'], 'MIN_EXCEEDS_MAX')
  if (d.replications > d.maxRuns) error(['replications'], 'EXCEEDS_RUN_LIMIT')
  if (d.storage < d.reserve) error(['reserve'], 'RESERVE_EXCEEDS_STORAGE')
  if (d.geometry === 'actual' && d.classes.some((c) => um(c.length) <= um(d.overhang))) {
    error(['overhang'], 'OVERHANG_EXCEEDS_VEHICLE')
  }
  if (d.lossK && d.lossK < d.lanes) error(['lossK'], 'K_BELOW_LANE_COUNT')
  if (d.lossK && d.initialQueue + d.initial.length > d.lossK) error(['initialQueue'], 'INITIAL_EXCEEDS_K')
  if (new Set(d.boundaries.map((b) => b.name)).size !== d.boundaries.length) {
    error(['boundaries'], 'DUPLICATE_BOUNDARY')
  }
  d.boundaries.forEach((b, i) => {
    if (b.distance < d.reserve) error(['boundaries', i, 'distance'], 'RESERVE_EXCEEDS_DISTANCE')
  })

  function checkService(s: Service | Component | undefined, path: Path) {
    if (!s) return
    if (s.kind === 'uniform' || s.kind === 'triangular') {
      if (s.min >= s.max) error([...path, 'max'], 'SERVICE_RANGE')
      if (s.kind === 'triangular' && (s.mode < s.min || s.mode > s.max))
        error([...path, 'mode'], 'SERVICE_MODE')
    }
    if ((s.kind === 'gamma' || s.kind === 'lognormal') && s.sd < 0.001) error([...path, 'sd'], 'SD_TOO_SMALL')
    if (s.kind === 'empirical' || s.kind === 'mixture') {
      const len = s.kind === 'mixture' && s.components.length ? s.components.length : s.values.length
      if (!len) error([...path, 'values'], 'EMPTY_SERVICE_DATA')
      if ((s.kind === 'mixture' || s.weights.length > 0) && s.weights.length !== len) {
        error([...path, 'weights'], 'SERVICE_WEIGHTS_LENGTH')
      }
      if (s.kind === 'mixture') s.components.forEach((c, i) => checkService(c, [...path, 'components', i]))
    }
  }
  checkService(d.service, ['service'])
  d.classes.forEach((c, i) => checkService(c.service, ['classes', i, 'service']))

  const laneIds = new Set<number>()
  d.laneSpecs.forEach((l, i) => {
    const path = ['laneSpecs', i]
    if (l.lane > d.lanes || laneIds.has(l.lane)) error([...path, 'lane'], 'LANE_INVALID_OR_REPEATED')
    laneIds.add(l.lane)
    if (l.storage != null && l.storage < d.reserve) error([...path, 'storage'], 'RESERVE_EXCEEDS_LANE')
    if (l.allowed?.some((id) => !ids.has(id))) error([...path, 'allowed'], 'UNKNOWN_CLASS')
    checkService(l.service, [...path, 'service'])
    for (const [id, s] of Object.entries(l.byClass ?? {})) {
      if (!ids.has(id)) error([...path, 'byClass', id], 'UNKNOWN_CLASS')
      checkService(s, [...path, 'byClass', id])
    }
  })
  const active = new Set<number>()
  d.initial.forEach((v, i) => {
    if (!ids.has(v.classId)) error(['initial', i, 'classId'], 'UNKNOWN_CLASS')
    if (v.lane != null) {
      const spec = d.laneSpecs.find((l) => l.lane === v.lane)
      if (v.lane > d.lanes || (spec?.allowed && !spec.allowed.includes(v.classId))) {
        error(['initial', i, 'lane'], 'INITIAL_LANE_INELIGIBLE')
      }
      if (d.queue === 'shared' && !v.remaining && d.lanes > 1)
        error(['initial', i, 'lane'], 'SHARED_WAITER_HAS_NO_LANE')
    }
    if (v.remaining) {
      if (!v.lane || active.has(v.lane))
        error(['initial', i, 'lane'], 'INITIAL_SERVICE_REQUIRES_DISTINCT_LANE')
      else active.add(v.lane)
    }
  })
  const until = new Map<number, number>()
  d.closures
    .map((c, i) => ({ ...c, i }))
    .sort((a, b) => a.start - b.start)
    .forEach((c) => {
      if (c.lane > d.lanes) error(['closures', c.i, 'lane'], 'UNKNOWN_LANE')
      if (tick(c.start) < from || tick(c.end) <= tick(c.start)) error(['closures', c.i], 'CLOSURE_INTERVAL')
      if (tick(c.start) < (until.get(c.lane) ?? from)) error(['closures', c.i], 'OVERLAPPING_CLOSURES')
      until.set(c.lane, tick(c.end))
    })

  const a = d.arrival
  let size = 0
  if (a.kind === 'observed') {
    if (a.classIds.length && a.classIds.length !== a.times.length)
      error(['arrival', 'classIds'], 'OBSERVED_CLASS_COUNT')
    a.classIds.forEach((id, i) => {
      if (!ids.has(id)) error(['arrival', 'classIds', i], 'UNKNOWN_CLASS')
    })
    a.times.forEach((t, i) => {
      if (tick(t) < from || tick(t) >= end) error(['arrival', 'times', i], 'OBSERVED_OUTSIDE_WINDOW')
      if (i && t < a.times[i - 1]) error(['arrival', 'times', i], 'OBSERVED_NOT_SORTED')
    })
    size = a.times.length
  } else if (a.kind === 'platoon') {
    if (tick(a.spacing) * (a.group - 1) >= tick(a.cycle)) error(['arrival', 'spacing'], 'PLATOON_OVERLAP')
    if (a.periods.length && a.backgroundRate)
      error(['arrival', 'backgroundRate'], 'BACKGROUND_NOT_FIXED_COUNT')
    if (from < 0 && tick(a.offset) >= tick(a.cycle))
      error(['arrival', 'offset'], 'WARMUP_PHASE_EXCEEDS_CYCLE')
    size = platoonSize(d) + (a.backgroundRate * (end - from)) / 3600000
  } else if (a.kind === 'fixed') size = a.count + Math.round((a.count * -from) / end)
  else if (a.kind === 'constant')
    size = Math.floor((a.rate * -from) / 3600000) + Math.ceil((a.rate * end) / 3600000)
  else if (a.kind !== 'profile') size = (a.rate * (end - from)) / 3600000

  if (a.kind === 'profile' || (a.kind === 'platoon' && a.periods.length)) {
    let last = from
    a.periods.forEach((p, i) => {
      const path = ['arrival', 'periods', i]
      if (tick(p.start) !== last)
        error([...path, 'start'], tick(p.start) < last ? 'PERIOD_OVERLAP' : 'PERIOD_GAP')
      if (tick(p.end) <= tick(p.start)) error([...path, 'end'], 'PERIOD_DURATION')
      if (p.unit === 'count' && !Number.isInteger(p.value)) error([...path, 'value'], 'COUNT_INTEGER')
      if ((p.kind === 'fixed' || a.kind === 'platoon') && p.unit !== 'count')
        error([...path, 'unit'], 'COUNT_REQUIRED')
      if (a.kind === 'profile')
        size += p.unit === 'count' ? p.value : Math.ceil((p.value * (tick(p.end) - tick(p.start))) / 3600000)
      last = tick(p.end)
    })
    if (last !== end) error(['arrival', 'periods'], 'PERIOD_COVERAGE')
  }
  size += d.initialQueue + d.initial.length
  if (size > limit || size * d.lanes > laneBudget) error(['arrival'], 'DES_RUN_SIZE_LIMIT')
  if (!invalid && a.kind === 'platoon' && a.periods.length) {
    const rows = arrivals(d, 0)
    let j = d.initialQueue + d.initial.length
    a.periods.forEach((p, i) => {
      const before = j
      while (j < rows.length && rows[j].t < tick(p.end)) j++
      if (j - before !== p.value) error(['arrival', 'periods', i, 'value'], 'PLATOON_COUNT_MISMATCH')
    })
  }
})

export function exampleDes(service = 8): DesInput {
  return desSchema.parse({ arrival: { kind: 'platoon' }, service: { kind: 'constant', mean: service } })
}
