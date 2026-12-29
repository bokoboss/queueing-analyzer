import { calculate, compare, type Grid } from './design'
import type { Scenario, Criterion } from './domain'
export type Job =
  | { type: 'run'; scenario: Scenario; replication?: number }
  | { type: 'compare'; scenarios: Scenario[]; criterion: Criterion; grid?: Grid }
self.onmessage = async ({ data }: MessageEvent<Job>) => {
  const progress = (i: number, n: number) => {
    if (i % Math.ceil(n / 100) === 0 || i === n) self.postMessage({ progress: [i, n] })
  }
  try {
    if (data.type === 'run')
      self.postMessage({ run: await calculate(data.scenario, data.replication, progress) })
    else self.postMessage({ rows: await compare(data.scenarios, data.criterion, data.grid, progress) })
  } catch (err) {
    self.postMessage({ error: String(err) })
  }
}
