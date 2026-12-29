import type { ComparisonRow, Project, Run, Scenario } from '../domain'
import type { TraceStep } from '../trace'

export interface ReportContext {
  project: Project
  run: Run
  comparison?: ComparisonRow[]
  en?: boolean
  summary?: boolean
  /** One-based section numbers. Omitting this property includes all applicable sections. */
  sections?: number[]
  metric?: string
  /** Applies only to the AI handoff. Redaction is the default. */
  redact?: boolean
}

export type Format = 'pdf' | 'docx' | 'xlsx' | 'csv' | 'json' | 'md' | 'png' | 'svg' | 'zip' | 'ai'
export type Cell = number | string | null
export interface Table {
  name: string
  headers: string[]
  rows: Cell[][]
}
export interface Section {
  number: number
  title: string
  paragraphs: string[]
  tables: Table[]
}

export function scenarioOf({ project, run }: ReportContext): Scenario {
  const scenario = project.scenarios.find((s) => s.id === run.scenarioId)
  if (
    !scenario ||
    !run[scenario.mode] ||
    (run.des && run.des.runId !== run.runId) ||
    run.trace.some((t) => t.runId !== run.runId)
  )
    throw new Error('REPORT_RUN_MISMATCH')
  return scenario
}

/** Keep the trace in engine order, including the full transitive dependency graph. */
export function selectedSteps({ run, metric }: ReportContext): TraceStep[] {
  if (!metric) return run.trace
  const needed = new Set([metric])
  const keep = new Set<TraceStep>()
  for (let prev = -1; prev !== keep.size;) {
    prev = keep.size
    for (const step of run.trace) {
      if (needed.has(step.metricId) || needed.has(step.stepId)) {
        keep.add(step)
        step.dependencies.forEach((id) => needed.add(id))
      }
    }
  }
  if (!keep.size) throw new Error('REPORT_UNKNOWN_METRIC')
  return run.trace.filter((t) => keep.has(t))
}

export function asCell(v: unknown): Cell {
  if (v == null) return null
  if (typeof v === 'number' || typeof v === 'string') return v
  return JSON.stringify(v)
}

export const table = (name: string, headers: string[], rows: Cell[][]): Table => ({ name, headers, rows })

/** Tabular source data, one leaf per row, with the original field path preserved. */
export function fields(data: unknown, path = ''): Cell[][] {
  if (data && typeof data === 'object') {
    const entries = Object.entries(data)
    if (entries.length)
      return entries.flatMap(([k, v]) =>
        fields(v, Array.isArray(data) ? `${path}[${k}]` : path ? `${path}.${k}` : k),
      )
  }
  return [[path, asCell(data)]]
}

export function fromObjects<T extends object>(name: string, values: T[], keys: (keyof T & string)[]): Table {
  return table(
    name,
    keys,
    values.map((v) => keys.map((k) => asCell(v[k]))),
  )
}
