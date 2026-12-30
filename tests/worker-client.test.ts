import { afterEach, expect, it, vi } from 'vitest'
import { startWorker } from '../src/workerClient'

function setup() {
  vi.useFakeTimers()
  const workers: Worker[] = []
  const create = () => {
    const worker = { terminate: vi.fn(), postMessage: vi.fn() } as unknown as Worker
    workers.push(worker)
    return worker
  }
  const receive = vi.fn()
  const failed = vi.fn()
  const input = { type: 'run', replication: 3 }
  const stop = startWorker(create, input, receive, failed)
  const error = (n: number) => workers[n].onerror?.(new Event('error') as ErrorEvent)
  const send = (n: number, data: unknown) => workers[n].onmessage?.(new MessageEvent('message', { data }))
  return { workers, receive, failed, input, stop, error, send }
}

afterEach(() => vi.useRealTimers())

it('retries an unresponsive module once with the same inputs and drops late replies', () => {
  const { workers, receive, failed, input, error, send } = setup()
  error(0)
  expect(workers[0].terminate).toHaveBeenCalledOnce()
  vi.runAllTimers()
  expect(workers[1].postMessage).toHaveBeenCalledWith(input)
  send(0, { run: 'stale' })
  error(0)
  expect(receive).not.toHaveBeenCalled()
  expect(failed).not.toHaveBeenCalled()
  error(1)
  vi.runAllTimers()
  expect(workers).toHaveLength(2)
  expect(failed).toHaveBeenCalledOnce()
})

it('cancels a queued retry as soon as the user changes inputs or cancels', () => {
  const { stop, workers, failed, error, send, receive } = setup()
  error(0)
  stop()
  vi.runAllTimers()
  send(0, { run: 'stale' })
  expect(workers).toHaveLength(1)
  expect(receive).not.toHaveBeenCalled()
  expect(failed).not.toHaveBeenCalled()
})

it('does not restart calculations after progress or a domain error', () => {
  const { workers, failed, error, send, receive } = setup()
  send(0, { progress: [1, 4] })
  send(0, { error: 'Invalid period' })
  vi.runAllTimers()
  expect(receive).toHaveBeenLastCalledWith({ error: 'Invalid period' }, workers[0])
  expect(failed).not.toHaveBeenCalled()
  error(0)
  vi.runAllTimers()
  expect(workers).toHaveLength(1)
  expect(failed).toHaveBeenCalledOnce()
})

it('handles constructor failures without hanging in the busy state', () => {
  vi.useFakeTimers()
  const create = vi.fn(() => {
    throw new Error('Module unavailable')
  })
  const failed = vi.fn()
  startWorker(create, {}, vi.fn(), failed)
  vi.runAllTimers()
  expect(create).toHaveBeenCalledTimes(2)
  expect(failed).toHaveBeenCalledOnce()
})
