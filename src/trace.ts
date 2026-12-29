export const engineVersion = '2.0.2'

export interface TraceStep {
  runId: string
  metricId: string
  stepId: string
  methodVersion: string
  scope: string
  unit: string
  rawValue: number | null
  displayValue: string
  expression: string
  substitution: string
  th: string
  en: string
  noteTh: string
  noteEn: string
  dependencies: string[]
  operands: Record<string, number | string | null>
  warnings: string[]
  sourceRefs: string[]
  eventRefs: string[]
}

export function display(n: number | null | undefined, digits = 3): string {
  if (n == null || !Number.isFinite(n)) return 'N/A'
  if (n !== 0 && Math.abs(n) < 10 ** -digits) return n.toExponential(3)
  return n.toLocaleString('en-US', { maximumFractionDigits: digits })
}
export function step(
  runId: string,
  metricId: string,
  unit: string,
  rawValue: number | null,
  expression: string,
  substitution: string,
  th: string,
  en: string,
  options: Partial<TraceStep> = {},
): TraceStep {
  if (rawValue !== null && !Number.isFinite(rawValue)) throw new RangeError('NON_FINITE ' + metricId)
  return {
    runId,
    metricId,
    stepId: metricId,
    methodVersion: engineVersion,
    scope: 'run',
    unit,
    rawValue,
    displayValue: display(rawValue),
    expression,
    substitution,
    th,
    en,
    noteTh: '',
    noteEn: '',
    dependencies: [],
    operands: {},
    warnings: [],
    sourceRefs: [],
    eventRefs: [],
    ...options,
  }
}
