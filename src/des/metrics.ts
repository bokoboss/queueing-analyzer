import { seconds, tick } from './arrivals'
import type { Ledger } from './engine'
import { metres, um } from './scheduler'
import { percentiles } from './statistics'
import type {
  DesInput,
  HistoryRow,
  Interval,
  LaneMetrics,
  Metrics,
  Spill,
  Summary,
  PeriodResult,
} from './types'

export const dt = (r: HistoryRow) => tick(r.end) - tick(r.time)
export function measuredRows(d: DesInput, l: Ledger) {
  return l.history.filter((r) => r.time >= 0 && r.time < d.duration && r.end > r.time)
}
export function cohort(d: DesInput, l: Ledger) {
  return l.vehicles.filter((v) => !v.initial && v.arrival >= 0 && v.arrival < d.duration)
}

function spill(
  name: string,
  storage: number,
  duration: number,
  rows: HistoryRow[],
  laneIndex?: number,
  custom = false,
): Spill {
  const intervals: Interval[] = []
  let peakM = 0
  let peakExcess = 0
  let maxRatio: number | null = 0
  let exceed = 0
  let longest = 0
  for (const r of rows) {
    const lane = laneIndex == null ? null : r.lanes[laneIndex]
    // An independent queue's unassigned path is absent until the first
    // ineligible arrival. Its earlier occupancy is zero, not the site maximum.
    const x = laneIndex == null ? r.x : (lane?.x ?? 0)
    const excess = custom
      ? Math.max(0, metres(um(x) - um(storage)))
      : laneIndex == null
        ? r.excess
        : (lane?.excess ?? 0)
    peakM = Math.max(peakM, x)
    peakExcess = Math.max(peakExcess, excess)
    if (maxRatio != null) {
      if (custom || laneIndex != null) maxRatio = storage > 0 ? Math.max(maxRatio, x / storage) : null
      else
        for (const p of r.lanes) {
          if (p.storage === 0) {
            maxRatio = null
            break
          }
          maxRatio = Math.max(maxRatio, p.x / p.storage)
        }
    }
    if (excess > 0) {
      const prev = intervals[intervals.length - 1]
      if (prev && prev.end === r.time) {
        prev.end = r.end
        prev.duration = seconds(tick(r.end) - tick(prev.start))
      } else intervals.push({ start: r.time, end: r.end, duration: seconds(dt(r)) })
      exceed += dt(r)
      longest = Math.max(longest, intervals[intervals.length - 1].duration)
    }
  }
  return {
    name,
    storage,
    peakM,
    peakExcess,
    maxRatio,
    intervals,
    episodes: intervals.length,
    exceed: seconds(exceed),
    fraction: exceed / tick(duration),
    longest,
    meanDuration: intervals.length ? seconds(exceed) / intervals.length : 0,
    first: intervals[0]?.start ?? null,
  }
}

// A state can straddle many bins. Carry the left limit of each counter
// forward and clip only the duration, so boundary events enter the next bin.
function quarterHours(rows: HistoryRow[], T: number, initial: number) {
  let i = 0,
    lastIn = 0,
    lastOut = 0,
    lastRejected = 0
  const periods: PeriodResult[] = []
  for (let start = 0; start < T; start += 900000) {
    const end = Math.min(T, start + 900000)
    let peakQ = 0,
      peakM = 0,
      exceed = 0
    while (i < rows.length && tick(rows[i].end) <= start) i++
    let r = rows[i]
    while (i < rows.length && tick(rows[i].time) < end) {
      r = rows[i]
      peakQ = Math.max(peakQ, r.q)
      peakM = Math.max(peakM, r.x)
      if (r.excess > 0) exceed += Math.min(end, tick(r.end)) - Math.max(start, tick(r.time))
      if (tick(r.end) >= end) break
      i++
    }
    periods.push({
      start: seconds(start),
      end: seconds(end),
      initial,
      arrivals: r.arrivals - lastIn,
      departures: r.departures - lastOut,
      rejected: r.rejected - lastRejected,
      residual: r.n,
      peakQ,
      peakM,
      exceed: seconds(exceed),
    })
    initial = r.n
    lastIn = r.arrivals
    lastOut = r.departures
    lastRejected = r.rejected
  }
  return periods
}

// This pass is shared by retained and summary-only runs.
export function summarize(d: DesInput, l: Ledger, detailed: true): { summary: Summary; metrics: Metrics }
export function summarize(d: DesInput, l: Ledger, detailed: false): { summary: Summary }
export function summarize(d: DesInput, l: Ledger, detailed: boolean) {
  const T = tick(d.duration)
  const rows = measuredRows(d, l)
  const last = rows[rows.length - 1]
  const final = l.history[l.history.length - 1]
  const served = cohort(d, l).filter((v) => v.status !== 'rejected')
  const waits: [number, number][] = []
  let waitSum = 0
  let total = 0
  let waited = 0
  for (const v of served) {
    if (v.wait != null) {
      waits.push([v.wait, 1])
      waitSum += tick(v.wait)
      if (v.wait > 0) waited++
    }
    if (v.total != null) total += tick(v.total)
  }
  const complete = served.length > 0 && served.length === waits.length
  const meanWait = complete ? seconds(waitSum) / served.length : null
  const storage = metres(um(d.storage) - um(d.reserve))
  const all = spill('Site', storage, d.duration, rows)
  let peakN = 0
  let peakQ = 0
  let sumQ = 0
  let sumN = 0
  let sumX = 0
  let empty = 0
  let vehMs = 0
  let upstreamMs = 0
  let peakOverflow = 0
  let peakUpstream = 0
  let peakWaitingLength = 0
  const peakTimes: number[] = []
  let peak = false
  for (const r of rows) {
    const w = dt(r)
    peakN = Math.max(peakN, r.n)
    peakQ = Math.max(peakQ, r.q)
    sumQ += w * r.q
    sumN += w * r.n
    sumX += w * r.x
    if (r.n === 0) empty += w
    vehMs += w * r.overflow
    upstreamMs += w * r.upstream
    peakOverflow = Math.max(peakOverflow, r.overflow)
    peakUpstream = Math.max(peakUpstream, r.upstream)
    peakWaitingLength = Math.max(peakWaitingLength, r.waitingLength)
    if (!peak && r.x === all.peakM) peakTimes.push(r.time)
    peak = r.x === all.peakM
  }
  const timeX = percentiles(rows.map((r) => [r.x, dt(r)]))
  const summary: Summary = {
    replication: l.replication,
    seed: l.seed,
    arrivals: last.arrivals,
    departures: last.departures,
    rejected: last.rejected,
    residual: last.n,
    censored: final.n,
    clearance: final.n ? null : seconds(tick(final.time) - T),
    meanWait,
    meanQ: sumQ / T,
    peakQ,
    peakN,
    peakM: all.peakM,
    peakExcess: all.peakExcess,
    exceed: all.exceed,
    fraction: all.fraction,
    episodes: all.episodes,
    p95: timeX.p95,
    excessVehicleSeconds: seconds(vehMs),
  }
  if (!detailed) return { summary }
  const departures = new Array<number>(d.lanes).fill(0)
  for (const v of l.vehicles) {
    if (v.lane && v.departure != null && v.departure >= 0 && v.departure < d.duration)
      departures[v.lane - 1]++
  }
  let working = 0
  let open = 0
  const lanes: LaneMetrics[] = Array.from({ length: d.lanes }, (_, i) => {
    let laneOpen = 0
    let laneWork = 0
    let peakQ = 0
    let sumQ = 0
    for (const r of rows) {
      const lane = r.lanes[i]
      const occupied = lane.serving != null && lane.state !== 'pause'
      if (occupied || lane.state === 'open') laneOpen += dt(r)
      if (occupied) laneWork += dt(r)
      peakQ = Math.max(peakQ, lane.q)
      sumQ += dt(r) * lane.q
    }
    working += laneWork
    open += laneOpen
    return {
      ...spill('Lane ' + (i + 1), rows[0].lanes[i].storage, d.duration, rows, i),
      lane: i + 1,
      open: seconds(laneOpen),
      working: seconds(laneWork),
      utilization: laneOpen ? laneWork / laneOpen : null,
      peakQ,
      departures: departures[i],
      meanQ: sumQ / T,
    }
  })
  if (rows.some((r) => r.lanes.length > d.lanes)) {
    let peakHeld = 0
    let sumHeld = 0
    for (const r of rows) {
      const held = r.lanes[d.lanes]?.q ?? 0
      peakHeld = Math.max(peakHeld, held)
      sumHeld += dt(r) * held
    }
    lanes.push({
      ...spill(d.queue === 'shared' ? 'Shared' : 'Unassigned', storage, d.duration, rows, d.lanes),
      lane: 0,
      open: 0,
      working: 0,
      utilization: null,
      peakQ: peakHeld,
      departures: 0,
      meanQ: sumHeld / T,
    })
  }
  const boundaries = d.boundaries.map((b) =>
    spill(b.name, metres(um(b.distance) - um(d.reserve)), d.duration, rows, undefined, true),
  )
  const arrivals = cohort(d, l)
  const demandRate = (last.arrivals * 3600) / d.duration
  const metrics: Metrics = {
    ...summary,
    periods: quarterHours(rows, T, l.initial),
    initial: l.initial,
    residualQ: last.q,
    sumWait: seconds(waitSum),
    sampleSize: waits.length,
    maxWait: complete ? waits.reduce((mx, [value]) => Math.max(mx, value), 0) : null,
    meanTotal: complete && served.every((v) => v.departure != null) ? seconds(total) / served.length : null,
    probabilityWait: complete ? waited / served.length : null,
    emptyFraction: empty / T,
    meanN: sumN / T,
    meanM: sumX / T,
    peakTime: peakTimes[0],
    peakTimes,
    peakExcessTime: all.peakExcess > 0 ? rows.find((row) => row.excess === all.peakExcess)!.time : null,
    peakOverflow,
    peakUpstream,
    upstreamVehicleSeconds: seconds(upstreamMs),
    peakWaitingLength,
    utilization: open ? working / open : null,
    capacity: l.capacity,
    demandRate,
    intensity: l.capacity ? demandRate / l.capacity : null,
    throughput: (last.departures * 3600) / d.duration,
    storage,
    timeQ: percentiles(rows.map((r) => [r.q, dt(r)])),
    timeN: percentiles(rows.map((r) => [r.n, dt(r)])),
    timeX,
    arrivalQ: arrivals.length ? percentiles(arrivals.map((v) => [v.beforeQ, 1])) : null,
    arrivalX: arrivals.length ? percentiles(arrivals.map((v) => [v.beforeX, 1])) : null,
    wait: complete ? percentiles(waits) : null,
    spill: all,
    lanes,
    boundaries,
  }
  return { summary, metrics }
}
