import { resolve } from 'node:path'
import { Worker } from 'node:worker_threads'
import { build } from 'vite'
import { it, expect } from 'vitest'
import { exampleDes, simulate } from '../src/des'
import type { DesInput, DesResult } from '../src/des'

/** Bundle the actual module once in memory and run it in independent JS heaps. */
async function workerSource() {
  const bundle = await build({
    configFile: false,
    logLevel: 'silent',
    build: { target: 'es2022', write: false, lib: { entry: resolve('src/des/index.ts'), formats: ['es'] } },
  })
  if (!Array.isArray(bundle) && !('output' in bundle)) throw new Error('Expected a one-shot bundle')
  const files = Array.isArray(bundle) ? bundle[0].output : bundle.output
  const entry = files.find((x) => x.type === 'chunk' && x.isEntry)
  if (!entry || entry.type !== 'chunk') throw new Error('Missing DES worker entry')
  const url = 'data:text/javascript;base64,' + Buffer.from(entry.code).toString('base64')
  const source = [
    'import { parentPort, workerData } from "node:worker_threads"',
    'import { simulate } from "' + url + '"',
    'parentPort.postMessage(simulate(workerData.input,"worker",workerData.replication))',
  ].join('\n')
  return new URL('data:text/javascript;base64,' + Buffer.from(source).toString('base64'))
}

function run(source: URL, input: DesInput, replication: number) {
  return new Promise<DesResult>((resolve, reject) => {
    const worker = new Worker(source, { workerData: { input, replication }, execArgv: [] })
    worker.once('message', resolve)
    worker.once('error', reject)
    worker.once('exit', (code) => {
      if (code) reject(new Error('Worker exit ' + code))
    })
  })
}

it('seed replay matches one execution and two concurrent worker heaps', { timeout: 30000 }, async () => {
  const d = exampleDes()
  d.duration = 120
  d.arrival.kind = 'poisson'
  d.service.kind = 'gamma'
  d.service.sd = 5
  d.queue = 'split'
  d.lanes = 3
  d.replications = 6
  const source = await workerSource()
  const reference = simulate(d, 'worker', 3)
  const [full, other] = await Promise.all([run(source, d, 3), run(source, d, 5)])
  expect(full).toEqual(reference)
  expect(other.summaries).toEqual(full.summaries)
  expect(other.statistics).toEqual(full.statistics)
  expect(other.vehicles).toEqual(simulate(d, 'worker', 5).vehicles)
})
