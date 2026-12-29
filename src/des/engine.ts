import { arrivals, tick, seconds } from './arrivals'
import { choose, sampler, seedFor, serviceFor, serviceMoments, stream, streams } from './random'
import { Agenda, Line, mask, metres, um } from './scheduler'
import type { DesEvent, DesInput, HistoryRow, LaneState, Vehicle } from './types'

export interface Ledger {
  replication: number
  seed: number
  initial: number
  vehicles: Vehicle[]
  events: DesEvent[]
  history: HistoryRow[]
  warnings: string[]
  capacity: number | null
  nominal: {
    mean: number | null
    capacity: number
    weightedSum: number
    weight: number
    terms: { classId: string; weight: number; mean: number; distribution: string; source: string }[]
  }[]
}

interface Lane {
  lane: number
  state: LaneState['state']
  active: Vehicle | null
  knownEnd: number | null
  line: Line
  available: number
  weight: number
  pauses: { start: number; end: number }[]
}

function finishWithPauses(lane: Lane, start: number, work: number) {
  let finish = start + work
  let lo = 0
  let hi = lane.pauses.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (lane.pauses[mid].end <= start) lo = mid + 1
    else hi = mid
  }
  for (let i = lo; i < lane.pauses.length; i++) {
    const pause = lane.pauses[i]
    if (pause.start >= finish) break
    finish += pause.end - Math.max(start, pause.start)
  }
  return finish
}

function laneData(d: DesInput) {
  const lanes = Array.from({ length: d.lanes }, (_, i): Lane => {
    const spec = d.laneSpecs.find((l) => l.lane === i + 1)
    return {
      lane: i + 1,
      state: 'open',
      active: null,
      knownEnd: null,
      line: new Line(),
      available: um(spec?.storage ?? d.storage) - um(d.reserve),
      weight: spec?.weight ?? 1,
      pauses: [],
    }
  })
  const eligible = new Map(
    d.classes.map((c) => {
      const list = lanes.filter((lane) => {
        const allowed = d.laneSpecs.find((s) => s.lane === lane.lane)?.allowed
        return !allowed || allowed.includes(c.id)
      })
      return [
        c.id,
        {
          list,
          mask: mask(list.map((l) => l.lane)),
          split: choose(list.map((l) => l.weight)),
        },
      ]
    }),
  )
  // Class-specific channel override, vehicle class, lane, then facility.
  const services = lanes.map((l) => {
    const spec = d.laneSpecs.find((s) => s.lane === l.lane)
    return new Map(
      d.classes.map((c) => {
        const s = serviceFor(d, spec, c)
        const { mean, sd } = serviceMoments(s)
        return [c.id, { draw: sampler(s), mean, deterministic: sd === 0 }]
      }),
    )
  })
  let capacity = 0
  const nominal: Ledger['nominal'] = []
  for (const l of lanes) {
    let sum = 0
    let total = 0
    const terms: Ledger['nominal'][number]['terms'] = []
    const spec = d.laneSpecs.find((s) => s.lane === l.lane)
    for (const c of d.classes) {
      if (!eligible.get(c.id)!.list.includes(l)) continue
      const mean = services[l.lane - 1].get(c.id)!.mean
      const applied = serviceFor(d, spec, c)
      const source =
        applied === d.service
          ? 'default'
          : applied === spec?.service
            ? 'lane'
            : applied === c.service
              ? 'class'
              : 'lane.byClass'
      terms.push({ classId: c.id, weight: c.weight, mean, distribution: applied.kind, source })
      sum += mean * c.weight
      total += c.weight
    }
    const rate = total ? (3600 * total) / sum : 0
    nominal.push({ mean: total ? sum / total : null, capacity: rate, weightedSum: sum, weight: total, terms })
    capacity += rate
  }
  return { lanes, eligible, services, capacity, nominal }
}

// Single finite-horizon run. The event agenda never depends on the playback clock.
export function execute(d: DesInput, runId: string, replication: number, recordEvents = true): Ledger {
  const seed = seedFor(d, replication)
  const items = arrivals(d, seed)
  const vehicles: Vehicle[] = []
  const events: DesEvent[] = []
  const history: HistoryRow[] = []
  const warnings = new Set<string>()
  const start = -tick(d.warmup) || 0
  const end = tick(d.duration)
  const horizon = end + tick(d.drain)
  const agenda = new Agenda()
  const { lanes, eligible, services, capacity, nominal } = laneData(d)
  const common = new Line()
  const shared = d.queue === 'shared'
  const trunk = shared && d.lanes > 1
  const pitch = d.geometry === 'pitch'
  const serviceLength = (v: Vehicle) => um(pitch ? d.pitch : v.length)
  const overhang = pitch ? 0 : um(d.overhang)
  const split = um(d.splitDistance)
  const storage = um(d.storage) - um(d.reserve)
  const classes = new Map(d.classes.map((c) => [c.id, c]))
  const chooseClass = choose(d.classes.map((c) => c.weight))
  const initialCount = d.initial.length + d.initialQueue
  for (const t of [start, 0, end, horizon]) agenda.insert({ t, kind: 'boundary', lane: 0 })
  for (const c of d.closures) {
    agenda.insert({ t: tick(c.start), kind: c.kind, lane: c.lane })
    agenda.insert({ t: tick(c.end), kind: 'open', lane: c.lane })
    if (c.kind === 'pause') lanes[c.lane - 1].pauses.push({ start: tick(c.start), end: tick(c.end) })
  }
  for (const l of lanes) l.pauses.sort((a, b) => a.start - b.start)
  const route = (v: Vehicle, assigned?: number) => {
    if (assigned) return lanes[assigned - 1]
    if (shared) return null
    const { list, split } = eligible.get(v.classId)!
    if (!list.length) return null
    if (d.queue === 'split') return list[split(stream(seed, streams.split, v.id)())]
    const open = list.filter((l) => l.state === 'open')
    let best = Infinity
    let choice: Lane | null = null
    for (const l of open.length ? open : list) {
      // Residual work is known for a specified initial remainder or a
      // deterministic service. Never peek at a stochastic completion event.
      const residual = !l.active
        ? 0
        : l.knownEnd == null
          ? services[l.lane - 1].get(l.active.classId)!.mean
          : seconds(l.knownEnd - t)
      const load = d.queue === 'shortest' ? l.line.size + Number(l.active !== null) : l.line.work + residual
      if (load < best) {
        best = load
        choice = l
      }
    }
    return choice
  }

  let t = start
  let n = 0
  let busy = 0
  let received = 0
  let departures = 0
  let rejected = 0
  let initial = initialCount

  function log(kind: DesEvent['kind'], v: Vehicle | null, lane = v?.lane ?? null) {
    if (recordEvents)
      events.push({ id: events.length + 1, time: seconds(t), kind, vehicleId: v?.id ?? null, lane })
  }

  function begin(l: Lane, v: Vehicle, remaining?: number) {
    l.active = v
    busy++
    const service = services[l.lane - 1].get(v.classId)!
    const sample = remaining ?? service.draw(stream(seed, streams.service, v.id))
    const work = Math.max(1, tick(sample))
    if (!Number.isSafeInteger(work) || work > Number.MAX_SAFE_INTEGER - 3 * horizon) {
      throw new RangeError('SERVICE_DURATION_OUT_OF_TICK_RANGE')
    }
    if (tick(sample) === 0) warnings.add('SERVICE_CLAMPED_1MS')
    v.lane = l.lane
    v.start = seconds(t)
    v.status = 'serving'
    v.wait = v.initial ? null : seconds(t - tick(v.arrival))
    v.service = seconds(work)
    log('start', v)
    if (l.state === 'pause') pause(v)
    const finish = finishWithPauses(l, t, work)
    l.knownEnd = remaining != null || service.deterministic ? finish : null
    agenda.insert({ t: finish, kind: 'departure', lane: l.lane })
  }
  function pause(v: Vehicle) {
    v.status = 'paused'
    v.interruptions.push({ start: seconds(t), end: seconds(horizon), duration: seconds(horizon - t) })
  }
  function dispatch() {
    if (n === busy) return
    for (const l of lanes) {
      if (l.state !== 'open' || l.active) continue
      const v = (shared ? common : l.line).shift(l.lane)
      if (v) begin(l, v)
    }
  }

  // Evaluate the same geometry before each arrival and after full tick settlement.
  // A common lane (0) includes its downstream split distance once, never c times.
  function geometry(rows?: LaneState[]) {
    let x = 0
    let waitingLength = 0
    let excess = 0
    let overflow = 0
    let upstream = 0
    function inspect(lane: Lane | null, line: Line) {
      const active = lane?.active ?? null
      const service = active ? serviceLength(active) - overhang : 0
      if (active && trunk && service > split) warnings.add('SPLIT_BLOCKING_OUT_OF_SCOPE')
      const available = lane?.available ?? storage
      const wait = line.distance - line.gap
      // A follower's gap precedes its front. The first vehicle has no preceding gap.
      const offset = active ? service : !line.size ? 0 : (!lane && trunk ? split : -overhang) - line.gap
      const distance = offset + line.distance
      x = Math.max(x, distance)
      if (!rows) return
      waitingLength = Math.max(waitingLength, wait)
      const over = Math.max(0, distance - available)
      const virtual = over ? line.over(available - offset) : 0
      const beyond = virtual + Number(service > available)
      excess = Math.max(excess, over)
      overflow += beyond
      upstream += virtual
      rows.push({
        lane: lane?.lane ?? 0,
        serving: active?.id ?? null,
        state: lane?.state ?? 'open',
        q: line.size,
        x: metres(distance),
        storage: metres(available),
        excess: metres(over),
        overflow: beyond,
      })
    }
    for (const lane of lanes) inspect(lane, shared && !trunk ? common : lane.line)
    if (trunk || (!shared && common.size)) inspect(null, common)
    return { x: metres(x), waitingLength: metres(waitingLength), excess: metres(excess), overflow, upstream }
  }

  let cursor = 0
  for (;;) {
    t = Math.min(agenda.time, items[cursor]?.t ?? Infinity)
    if (t > horizon) break
    if (t === 0 && start < 0) {
      initial = n
      received = departures = rejected = 0
    }
    while (agenda.time === t) {
      const change = agenda.pop()
      if (change.kind === 'boundary') continue
      const l = lanes[change.lane - 1]
      const v = l.active
      if (change.kind === 'departure') {
        if (!v || v.status !== 'serving') throw new Error('DES_INVALID_DEPARTURE')
        v.departure = seconds(t)
        v.total = v.initial ? null : seconds(t - tick(v.arrival))
        v.status = 'departed'
        l.active = null
        l.knownEnd = null
        busy--
        departures++
        n--
        log('departure', v)
      } else {
        l.state = change.kind
        log(change.kind, v, l.lane)
        if (v && change.kind === 'pause') pause(v)
        if (v?.status === 'paused' && change.kind === 'open') {
          const stop = v.interruptions[v.interruptions.length - 1]
          stop.end = seconds(t)
          stop.duration = seconds(t - tick(stop.start))
          v.status = 'serving'
          log('resume', v)
        }
      }
    }
    dispatch()
    while (cursor < items.length && items[cursor].t === t) {
      const item = items[cursor++]
      const id = cursor
      const c = item.classId
        ? classes.get(item.classId)!
        : d.classes[d.classes.length === 1 ? 0 : chooseClass(stream(seed, streams.vehicle, id)())]
      const v: Vehicle = {
        runId,
        id,
        classId: c.id,
        length: c.length,
        gap: c.gap,
        initial: item.initial,
        arrival: seconds(t),
        lane: null,
        queueEntry: null,
        position: null,
        start: null,
        departure: null,
        wait: null,
        service: null,
        total: null,
        status: 'waiting',
        interruptions: [],
        beforeQ: n - busy,
        beforeN: n,
        beforeX: geometry().x,
      }
      vehicles.push(v)
      if (!item.initial) received++
      log(item.initial ? 'initial' : 'arrival', v, item.lane)
      if (d.lossK && n >= d.lossK) {
        rejected++
        v.status = 'rejected'
        log('reject', v)
        continue
      }
      n++
      if (item.remaining != null) {
        begin(lanes[item.lane! - 1], v, item.remaining)
        continue
      }
      const lane = route(v, item.lane)
      const { list, mask } = eligible.get(v.classId)!
      const line = shared ? common : (lane?.line ?? common)
      v.lane = shared ? null : (lane?.lane ?? null)
      v.queueEntry = seconds(t)
      v.position = line.size + 1
      const mean = lane ? services[lane.lane - 1].get(c.id)!.mean : 0
      line.push(v, serviceLength(v), pitch ? 0 : um(v.gap), mask, mean)
      if (!list.length) {
        warnings.add('NO_ELIGIBLE_LANE')
        log('held', v)
      } else if (lane ? lane.state !== 'open' : list.every((l) => l.state !== 'open')) {
        warnings.add('CLOSED_LANE_HOLD')
        log('held', v)
      }
      dispatch()
      if (v.start != null) v.position = 0
    }

    const laneRows: LaneState[] = []
    const snapshot = geometry(laneRows)
    const done = t >= end && n === 0
    const next = done ? t : Math.min(horizon, agenda.time, items[cursor]?.t ?? Infinity)
    const q = n - busy
    const row: HistoryRow = {
      time: seconds(t),
      end: seconds(next),
      q,
      n,
      busy,
      ...snapshot,
      arrivals: received,
      departures,
      rejected,
      lanes: laneRows,
    }
    if (
      initial + received !== departures + rejected + n ||
      q !== laneRows.reduce((sum, l) => sum + l.q, 0) ||
      q < snapshot.upstream ||
      busy < 0 ||
      busy > d.lanes
    )
      throw new Error('DES_CONSERVATION')
    history.push(row)
    if (done || t >= horizon) break
  }
  if (n) warnings.add('CENSORED')
  if (d.lossK) warnings.add('FINITE_LOSS_SYSTEM')
  return {
    replication,
    seed,
    initial,
    vehicles,
    events,
    history,
    warnings: [...warnings],
    capacity: capacity || null,
    nominal,
  }
}
