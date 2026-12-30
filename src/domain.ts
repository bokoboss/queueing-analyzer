import { z } from 'zod'
import { tick } from './des/clock'
import { quickSchema, exampleQuick, legacy, type QuickResult } from './analytical/schema'
import { desSchema, exampleDes, type DesResult } from './des'
import type { TraceStep } from './trace'

export { engineVersion } from './trace'
const short = z.string().max(256)
const text = z.string().max(8000)
const id = z.string().min(1).max(128)
export const metrics = {
  none: ['', ''],
  peakM: ['m', 'maximum across replications'],
  exceed: ['s', 'maximum union duration across replications'],
  meanWait: ['s', 'mean across replication means'],
  risk: ['fraction', 'per replication, 95% Wilson'],
  p95: ['m', 'p95 of replication maxima'],
  Wq: ['s', 'steady state'],
  Lq: ['units', 'steady state'],
} as const
export type Metric = keyof typeof metrics
const criterionSchema = z
  .strictObject({
    metric: z.enum(['none', 'peakM', 'exceed', 'meanWait', 'risk', 'p95', 'Wq', 'Lq']),
    threshold: z.number().min(0),
    operator: z.enum(['<=', '<']),
    source: short,
    status: z.enum(['draft', 'reviewed']),
    population: short,
    unit: short,
  })
  .superRefine((c, ctx) => {
    if (c.metric === 'risk' && c.threshold > 1) ctx.addIssue({ code: 'custom', message: 'RISK_0_1' })
    if (metrics[c.metric][0] !== c.unit || metrics[c.metric][1] !== c.population)
      ctx.addIssue({ code: 'custom', message: 'CRITERION_UNITS' })
  })
export type Criterion = z.infer<typeof criterionSchema>
export const noCriterion: Criterion = {
  metric: 'none',
  threshold: 0,
  operator: '<=',
  source: '',
  status: 'draft',
  unit: '',
  population: '',
}
// Imported observations are evidence. Only the editable DES parameters drive a run.
const demandImportSchema = z.strictObject({
  file: short,
  sheet: short,
  gate: short,
  direction: z.enum(['in', 'out']),
  origin: short,
  mapping: z.record(short, short),
  split: text,
  kind: z.enum(['constant', 'fixed', 'poisson', 'observed', 'platoon']),
  unit: z.enum(['count', 'rate', 'timestamp']),
  // Source row, original start, end, value, class, relative start/end, allocated quantity
  rows: z
    .array(
      z.tuple([
        z.int().positive(),
        short,
        short,
        short,
        short,
        z.number(),
        z.number().nullable(),
        z.number(),
      ]),
    )
    .max(250000),
})
export type DemandImportRecord = z.infer<typeof demandImportSchema>
export const scenarioSchema = z.strictObject({
  id,
  parentId: short,
  name: short.trim().min(1),
  gateId: short.trim().min(1),
  referenceLine: short.optional(),
  direction: z.enum(['in', 'out']),
  day: short,
  year: z.int().min(1900).max(3000),
  phase: short,
  date: z.iso.date(),
  start: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  facility: short,
  source: text,
  sourceType: z.enum(['synthetic', 'survey', 'assumption', 'default', 'user', 'legacy']),
  observedDate: z.union([z.iso.date(), z.literal('')]),
  sources: z.record(short, text),
  demandImport: demandImportSchema.optional(),
  // Only the active form values are kept. The simulation always uses des.
  guide: z
    .strictObject({
      input: z.enum(['total', 'table', 'times']),
      mode: z.enum(['group', 'even', 'fixed', 'times']),
      unsure: z.boolean(),
      unit: z.enum(['seconds', 'hourly']),
      size: z.int().min(2).max(10000),
      gap: z.number().min(0).max(3600),
      parts: z.array(z.tuple([z.number().positive().max(86400), z.int().min(0).max(10000)])).max(50000),
      sample: z.boolean(),
    })
    .optional(),
  des: desSchema,
  autoReplications: z.boolean().optional(),
  quick: quickSchema,
  mode: z.enum(['des', 'quick']),
  criterion: criterionSchema,
  inactiveCriterion: criterionSchema.optional(),
})
export type Scenario = z.infer<typeof scenarioSchema>

// A calculation can use either input set without changing the saved scenario.
export function forMethod(s: Scenario, mode: Scenario['mode']): Scenario {
  return mode === s.mode
    ? s
    : {
        ...s,
        mode,
        criterion: s.inactiveCriterion ?? { ...noCriterion },
        inactiveCriterion: s.criterion,
      }
}
export const projectSchema = z
  .strictObject({
    schemaVersion: z.literal(2),
    projectId: id,
    revision: z.int().nonnegative(),
    name: short.trim().min(1),
    purpose: text,
    client: short,
    location: short,
    reviewer: short,
    assessmentDate: z.iso.date().optional(),
    timezone: short.trim().min(1),
    source: text,
    units: z.literal('s, m, veh/h'),
    rounding: z.literal('nearest ms, display 3 dp'),
    scenarios: z.array(scenarioSchema).max(500),
    activeId: short,
  })
  .superRefine((p, ctx) => {
    const ids = new Set(p.scenarios.map((s) => s.id))
    if (ids.size !== p.scenarios.length || (ids.size ? !ids.has(p.activeId) : !!p.activeId))
      ctx.addIssue({ code: 'custom', message: 'SCENARIO_IDS' })
  })
export type Project = z.infer<typeof projectSchema>

export function removeActiveScenario(p: Project): Project {
  const index = p.scenarios.findIndex((s) => s.id === p.activeId)
  if (index < 0) throw Error('SCENARIO_UNAVAILABLE')
  const scenarios = p.scenarios
    .filter((s) => s.id !== p.activeId)
    .map((s) => (s.parentId === p.activeId ? { ...s, parentId: '' } : s))
  const activeId = (scenarios[index] ?? scenarios.at(-1))?.id ?? ''
  return { ...p, scenarios, activeId, revision: p.revision + 1 }
}
export interface Run {
  runId: string
  inputHash: string
  created: string
  engineVersion: string
  scenarioId: string
  des?: DesResult
  quick?: QuickResult
  trace: TraceStep[]
}
export interface ComparisonRow {
  inputHash?: string
  created?: string
  pairedBaseline?: {
    runId: string
    inputHash?: string
    created?: string
    scenario: Scenario
    trace: TraceStep[]
  }
  name: string
  runId: string
  metric: string
  unit: string
  value: number | null
  delta: number | null
  percent: number | null
  assessment: string
  trace: TraceStep[]
  scenario: Scenario
  testValue?: number
  ci?: [number, number] | null
  summary: {
    wait: number | null
    peak: number | null
    exceed: number | null
    service: number | null
    storage: number | null
  }
  reason: string
}
export function newProject(name: string): Project {
  return {
    schemaVersion: 2,
    projectId: crypto.randomUUID(),
    revision: 1,
    name,
    client: '',
    location: '',
    reviewer: '',
    assessmentDate: new Date().toLocaleDateString('sv-SE'),
    timezone: 'Asia/Bangkok',
    purpose: '',
    source: '',
    units: 's, m, veh/h',
    rounding: 'nearest ms, display 3 dp',
    scenarios: [],
    activeId: '',
  }
}
export function scenario(name: string, synthetic = false, seconds = 8): Scenario {
  const date = synthetic ? '2026-12-29' : new Date().toLocaleDateString('sv-SE')
  return {
    id: crypto.randomUUID(),
    name,
    parentId: '',
    gateId: 'A',
    day: 'weekday',
    direction: 'in',
    date,
    year: Number(date.slice(0, 4)),
    phase: '',
    start: '17:00',
    facility: 'barrier',
    source: synthetic ? 'Synthetic · G series' : '',
    sourceType: synthetic ? 'synthetic' : 'default',
    observedDate: '',
    sources: {},
    mode: 'des',
    des: synthetic
      ? exampleDes(seconds)
      : { ...exampleDes(), arrival: { ...exampleDes().arrival, kind: 'constant', rate: 0 } },
    quick: { ...exampleQuick(), ...(!synthetic && { lambda: 0, origin: 'Default' }) },
    criterion: { ...noCriterion },
  }
}
export function examples(en = false): Project {
  const list = [8, 6, 4, 3].map((s) => scenario('G0' + s, true, s))
  list.slice(1).forEach((s) => (s.parentId = list[0].id))
  return {
    ...newProject(en ? 'Example project' : 'โครงการตัวอย่าง'),
    purpose: en ? 'Check proposed storage at a barrier' : 'ตรวจสอบพื้นที่สะสมรถบริเวณหน้าไม้กั้น',
    source: 'Synthetic',
    assessmentDate: list[0].date,
    scenarios: list,
    activeId: list[0].id,
  }
}
export function importMatches(s: Scenario) {
  const e = s.demandImport,
    a = s.des.arrival
  if (
    !e ||
    s.mode !== 'des' ||
    e.gate !== s.gateId ||
    e.direction !== s.direction ||
    e.origin !== s.date + 'T' + s.start
  )
    return false
  if (e.kind === 'observed')
    return (
      a.kind === 'observed' &&
      e.rows.length === a.times.length &&
      e.rows.every((r, i) => r[5] === a.times[i] && r[4] === (a.classIds[i] ?? ''))
    )
  return (
    a.kind === (e.kind === 'platoon' ? 'platoon' : 'profile') &&
    a.periods.length === e.rows.length &&
    a.periods.every((p, i) => {
      const r = e.rows[i]
      return (
        p.kind === (e.kind === 'platoon' ? 'constant' : e.kind) &&
        p.start === r[5] &&
        p.end === r[6] &&
        p.value === r[7] &&
        p.unit === e.unit
      )
    })
  )
}
export function rateAtImport(row: DemandImportRecord['rows'][number], unit: DemandImportRecord['unit']) {
  const end = row[6]
  const duration = end == null ? 0 : tick(end) - tick(row[5])
  if (duration <= 0) return null
  return unit === 'rate' ? row[7] : (row[7] * 3600000) / duration
}

export function parseProject(data: unknown): Project {
  if (Array.isArray(data)) {
    const scenarios = legacy(data).map(({ name, input }): Scenario => ({
      ...scenario(name),
      mode: 'quick',
      quick: input,
      sourceType: 'legacy',
      source: input.origin,
    }))
    return projectSchema.parse({
      ...newProject('Legacy · unverified'),
      scenarios,
      activeId: scenarios[0]?.id,
    })
  }
  if (data && typeof data === 'object' && 'project' in data) {
    if ('schemaVersion' in data && data.schemaVersion !== 2) throw Error('UNSUPPORTED_SCHEMA_VERSION')
    return projectSchema.parse(data.project)
  }
  return projectSchema.parse(data)
}
export function snapshot(p: Project, s: Scenario): Project {
  return {
    ...p,
    revision: p.revision + 1,
    activeId: s.id,
    scenarios: p.scenarios.map((a) => (a.id === s.id ? s : a)),
  }
}
export function timeLabel(s: Scenario, seconds: number, full = false) {
  const origin = Date.parse(s.date + 'T' + s.start + ':00Z')
  if (!Number.isFinite(origin + seconds)) return '–'
  const date = new Date(origin + tick(seconds)).toISOString()
  const prefix = full || s.date !== date.slice(0, 10) ? date.slice(0, 10) + ' ' : ''
  const length = date.slice(20, 23) !== '000' ? 23 : full && date.slice(17, 19) === '00' ? 16 : 19
  return prefix + date.slice(11, length)
}
export async function inputHash(s: Scenario) {
  const buffer = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(s)))
  return Array.from(new Uint8Array(buffer), (n) => n.toString(16).padStart(2, '0')).join('')
}
