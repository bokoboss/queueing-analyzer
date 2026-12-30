import type { ComparisonRow, Run } from './domain'
import type { Job } from './worker'

type Update = { progress?: [number, number]; error?: string; run?: Run; rows?: ComparisonRow[] }

// A failed module fetch can surface as an error event with no message. Retry only
// during startup, never after progress, a computed result or a validation error.
export function startWorker<T>(
  create: () => Worker,
  input: unknown,
  receive: (data: T, worker: Worker) => void,
  failed: () => void,
) {
  let active: Worker | undefined
  let retry: ReturnType<typeof setTimeout> | undefined
  let started = false
  function stop() {
    clearTimeout(retry)
    active?.terminate()
    active = undefined
  }
  function failure() {
    stop()
    if (!started && retry === undefined) retry = setTimeout(launch, 250)
    else failed()
  }
  function launch() {
    try {
      const worker = create()
      active = worker
      worker.onmessage = ({ data }) => {
        if (worker !== active) return
        started = true
        receive(data, worker)
      }
      worker.onerror = (event) => {
        event.preventDefault()
        if (worker === active) failure()
      }
      worker.onmessageerror = () => {
        if (worker !== active) return
        stop()
        failed()
      }
      worker.postMessage(input)
    } catch {
      failure()
    }
  }
  launch()
  return stop
}

export function startJob(job: Job, receive: (data: Update, worker: Worker) => void, failed: () => void) {
  return startWorker(
    () => new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' }),
    job,
    receive,
    failed,
  )
}
