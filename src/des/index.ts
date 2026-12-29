import { distributions } from './distributions'
export { distributionStep } from './distributions'
import { seconds, tick } from './arrivals'
import { execute } from './engine'
import { summarize } from './metrics'
import { desSchema } from './schema'
import { aggregate } from './statistics'
import { desTrace } from './trace'
import type { DesInput, DesResult, Summary } from './types'

export * from './types'
export { desSchema, exampleDes } from './schema'
export { serviceMoments, RNG_NAME, streams, seedFor } from './random'
export { wilson, percentiles } from './statistics'
export { snapshotStep } from './trace'

/** Reconstruct one ledger by replication number, retaining only summaries for the rest. */
export function simulate(
  input: DesInput,
  runId: string,
  replication = 1,
  onProgress?: (completed: number, total: number) => void,
): DesResult {
  const d = desSchema.parse(input)
  d.duration = seconds(tick(d.duration))
  d.warmup = seconds(tick(d.warmup))
  d.drain = seconds(tick(d.drain))
  if (!Number.isInteger(replication) || replication < 1 || replication > d.replications) {
    throw new RangeError('REPLICATION_INDEX')
  }
  const warnings = new Set<string>()
  const summaries: Summary[] = []
  const selected = execute(d, runId, replication)
  const { summary, metrics } = summarize(d, selected, true)
  for (let i = 1; i <= d.replications; i++) {
    if (i === replication) {
      summaries.push(summary)
      for (const w of selected.warnings) warnings.add(w)
    } else {
      const other = execute(d, runId, i, false)
      summaries.push(summarize(d, other, false).summary)
      for (const w of other.warnings) warnings.add(w)
    }
    onProgress?.(i, d.replications)
  }
  const statistics = aggregate(d, summaries)
  if (statistics.random) {
    if (statistics.runs < d.minRuns) warnings.add('BELOW_MINIMUM_REPLICATIONS')
    if (d.phase === 'pilot') warnings.add('PILOT_ONLY')
    if ((statistics.suggestedRuns ?? 0) > d.maxRuns) warnings.add('PILOT_EXCEEDS_RUN_LIMIT')
    if ((statistics.precision ?? 1) > d.precision) warnings.add('RISK_PRECISION_UNMET')
    if (statistics.runs < 100) warnings.add('SPARSE_UPPER_TAIL')
  } else if (d.replications > 1) warnings.add('DETERMINISTIC_REPEATS')
  if (metrics.meanWait == null && metrics.sampleSize === 0) warnings.add('NO_WAIT_SAMPLE')
  const result: DesResult = {
    runId,
    replication,
    vehicles: selected.vehicles,
    events: selected.events,
    history: selected.history,
    intervals: metrics.spill.intervals,
    distributions: distributions(selected.vehicles, summaries),
    metrics,
    summaries,
    statistics,
    trace: [],
    warnings: [...warnings],
  }
  result.trace = desTrace(d, result, selected.nominal)
  return result
}
