import { readFile } from 'node:fs/promises'
import { cpus, totalmem } from 'node:os'
import { resolve } from 'node:path'
import { runnerImport } from 'vite'

const { module: engine } = await runnerImport(resolve('src/analytical/index.ts'), { configFile: false })
const x = engine.exampleQuick()
const oracle = JSON.parse(await readFile(new URL('./analytical_oracle.json', import.meta.url), 'utf8'))
const inputs = oracle.main.map((i) => ({ ...x, model: i.model, c: i.c, K: i.K ?? 5, lambda: i.rate }))
const critical = { ...x, K: 100000, c: 2, model: 'M/M/c/K', lambda: 900 }

function measure(batch, samples) {
  const durations = []
  for (let i = 0; i < 10 + samples; i++) {
    const start = performance.now()
    for (const input of batch) engine.analyze(input, 'benchmark')
    if (i >= 10) durations.push(performance.now() - start)
  }
  durations.sort((a, b) => a - b)
  return {
    samples,
    casesPerSample: batch.length,
    medianMs: durations[Math.ceil(samples * 0.5) - 1],
    p95Ms: durations[Math.ceil(samples * 0.95) - 1],
    processPeakRssMiB: process.resourceUsage().maxRSS / 1024,
  }
}

console.log(
  JSON.stringify(
    {
      platform: process.platform,
      arch: process.arch,
      node: process.version,
      model: cpus()[0].model,
      ramGiB: totalmem() / 2 ** 30,
      analytical: measure(inputs, 100),
      finite100000: measure([critical], 20),
    },
    null,
    2,
  ),
)
