import { z } from 'zod'
import type { TraceStep } from '../trace'

// External times are seconds relative to measurement start. Geometry is in metres.
// All lane numbers, replication numbers, vehicle IDs and event IDs are 1-based.
const sec = z.number().min(0).max(604800)
const duration = sec.min(0.001)
const instant = z.number().min(-604800).max(1209600)
const distance = z.number().min(0).max(100000)
const weight = z.number().min(1e-9).max(1e9)
const dimension = distance.min(0.000001).max(1000)
const lane = z.int().min(1).max(64)
const count = z.int().min(0).max(250000)
const name = z.string().trim().min(1).max(128)
const component = z.strictObject({
  kind: z.enum(['constant', 'exponential', 'uniform', 'triangular', 'lognormal', 'gamma', 'empirical']),
  mean: duration.default(8),
  sd: sec.default(2),
  min: duration.default(4),
  mode: duration.default(8),
  max: duration.default(12),
  values: z.array(duration).max(100000).default([4, 12, 60]),
  weights: z.array(weight).max(100000).default([]),
})
export const serviceSchema = component.extend({
  kind: z.enum([...component.shape.kind.options, 'mixture']),
  components: z.array(component).max(100).default([]),
})
export type Service = z.infer<typeof serviceSchema>
export type Component = z.infer<typeof component>
const period = z.strictObject({
  start: instant,
  end: instant,
  kind: z.enum(['constant', 'poisson', 'fixed']),
  unit: z.enum(['count', 'rate']),
  value: z.number().min(0).max(1e6),
})
export type Period = z.infer<typeof period>
const arrivalSchema = z.strictObject({
  kind: z.enum(['constant', 'poisson', 'fixed', 'platoon', 'observed', 'profile']),
  rate: z.number().min(0).max(1e6).default(300),
  count: count.default(300),
  group: count.min(1).default(10),
  cycle: duration.default(120),
  spacing: sec.default(2),
  offset: sec.default(0),
  backgroundRate: z.number().min(0).max(1e6).default(0),
  times: z.array(instant).max(250000).default([]),
  classIds: z.array(name).max(250000).default([]),
  // A guided table can include empty intervals in addition to the measured vehicles.
  periods: z.array(period).max(50000).default([]),
})
export type Arrival = z.infer<typeof arrivalSchema>
const vehicleClass = z.strictObject({
  id: name,
  weight,
  length: dimension,
  gap: distance.max(1000),
  service: serviceSchema.optional(),
})
export type VehicleClass = z.infer<typeof vehicleClass>
const laneSpec = z.strictObject({
  lane,
  weight: weight.optional(),
  allowed: z.array(name).optional(),
  service: serviceSchema.optional(),
  byClass: z.record(name, serviceSchema).optional(),
  storage: distance.optional(),
})
const closure = z.strictObject({
  lane,
  start: instant,
  end: instant,
  kind: z.enum(['planned', 'pause']),
})
export const desBase = z.strictObject({
  arrival: arrivalSchema,
  service: serviceSchema,
  duration: duration.default(3600),
  warmup: sec.default(0),
  drain: sec.default(7200),
  initialQueue: count.default(0),
  initial: z
    .array(z.strictObject({ classId: name, lane: lane.optional(), remaining: duration.optional() }))
    .max(250000)
    .default([]),
  lanes: lane.default(1),
  queue: z.enum(['shared', 'shortest', 'expected', 'split']).default('shared'),
  laneSpecs: z.array(laneSpec).max(64).default([]),
  closures: z.array(closure).max(2048).default([]),
  lossK: count.default(0),
  geometry: z.enum(['pitch', 'actual']).default('pitch'),
  pitch: dimension.default(6),
  storage: distance.default(30),
  reserve: distance.default(0),
  overhang: distance.default(0),
  splitDistance: distance.default(6),
  boundaries: z.array(z.strictObject({ name, distance })).max(40).default([]),
  classes: z
    .array(vehicleClass)
    .min(1)
    .max(64)
    .default([{ id: 'car', weight: 1, length: 5, gap: 1 }]),
  seed: z.int().min(0).max(4294967295).default(20261229),
  replications: z.int().min(1).max(50000).default(1),
  precision: z.number().min(1e-6).max(1).default(0.05),
  minRuns: z.int().min(1).max(50000).default(30),
  maxRuns: z.int().min(1).max(50000).default(10000),
  phase: z.enum(['pilot', 'confirm']).default('confirm'),
})
export type DesInput = z.infer<typeof desBase>
export const defaultRandomRuns = 100

export interface Vehicle {
  runId: string
  id: number
  classId: string
  length: number
  gap: number
  initial: boolean
  arrival: number
  lane: number | null
  queueEntry: number | null
  position: number | null
  start: number | null
  departure: number | null
  service: number | null
  wait: number | null
  total: number | null
  interruptions: Interval[]
  status: 'departed' | 'rejected' | 'waiting' | 'serving' | 'paused'
  beforeQ: number
  beforeN: number
  beforeX: number
}
export interface DesEvent {
  id: number
  time: number
  kind:
    | 'initial'
    | 'arrival'
    | 'start'
    | 'departure'
    | 'reject'
    | 'planned'
    | 'pause'
    | 'open'
    | 'resume'
    | 'held'
  vehicleId: number | null
  lane: number | null
}
export interface LaneState {
  lane: number
  serving: number | null // vehicle ID, includes a paused job
  state: 'open' | 'planned' | 'pause'
  q: number
  x: number
  storage: number
  excess: number
  overflow: number
}
export interface HistoryRow {
  time: number
  end: number
  q: number
  n: number
  busy: number // occupied service positions, including paused jobs
  x: number
  excess: number
  overflow: number
  upstream: number
  waitingLength: number
  arrivals: number
  departures: number
  rejected: number
  lanes: LaneState[]
}
export interface Interval {
  start: number
  end: number
  duration: number
}
export interface Percentiles {
  p50: number
  p85: number
  p95: number
  p99: number
}
export interface Spill {
  name: string
  storage: number
  peakM: number
  peakExcess: number
  maxRatio: number | null
  exceed: number
  fraction: number
  episodes: number
  intervals: Interval[]
  longest: number
  meanDuration: number
  first: number | null
}
export interface LaneMetrics extends Spill {
  lane: number
  open: number
  working: number
  utilization: number | null
  peakQ: number
  departures: number
  meanQ: number
}
export interface Summary {
  replication: number
  seed: number
  arrivals: number
  departures: number
  rejected: number
  residual: number
  censored: number
  clearance: number | null
  meanWait: number | null
  meanQ: number
  peakQ: number
  peakN: number
  peakM: number
  peakExcess: number
  exceed: number
  fraction: number
  episodes: number
  p95: number
  excessVehicleSeconds: number
}
export interface PeriodResult {
  start: number
  end: number
  initial: number
  arrivals: number
  departures: number
  rejected: number
  residual: number
  peakQ: number
  peakM: number
  exceed: number
}
export interface Metrics extends Summary {
  periods: PeriodResult[]
  initial: number
  residualQ: number
  sumWait: number
  sampleSize: number
  maxWait: number | null
  meanTotal: number | null
  probabilityWait: number | null
  emptyFraction: number
  meanN: number
  meanM: number
  peakTime: number
  peakExcessTime: number | null
  peakTimes: number[]
  peakOverflow: number
  peakUpstream: number
  upstreamVehicleSeconds: number
  peakWaitingLength: number
  utilization: number | null
  capacity: number | null
  demandRate: number
  intensity: number | null
  throughput: number
  storage: number
  timeQ: Percentiles
  timeN: Percentiles
  timeX: Percentiles
  arrivalQ: Percentiles | null
  arrivalX: Percentiles | null
  wait: Percentiles | null
  spill: Spill
  lanes: LaneMetrics[]
  boundaries: Spill[]
}
export type CI = [number, number]
export interface Statistics {
  random: boolean
  runs: number
  hits: number
  risk: number | null
  wilson: CI | null
  precision: number | null
  suggestedRuns: number | null
  peak: Percentiles
  p95CI: CI | null
  maxPeak: number
  meanExceed: number
  meanFraction: number
  meanWait: number | null
  waitCI: CI | null
}
export interface DesResult {
  distributions: ReturnType<typeof import('./distributions').distributions>
  runId: string
  replication: number
  vehicles: Vehicle[]
  events: DesEvent[]
  history: HistoryRow[]
  intervals: Interval[]
  metrics: Metrics
  summaries: Summary[]
  statistics: Statistics
  trace: TraceStep[]
  warnings: string[]
}
