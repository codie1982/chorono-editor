import { describe, expect, it, vi } from 'vitest'
import { OneShotWorkerClient, type OneShotWorkerHandle, type WorkerReply } from './OneShotWorkerClient'

/** Use a private fake worker to observe transport ownership without timers. */
function workerFixture() {
  const terminate = vi.fn()
  const worker: OneShotWorkerHandle<string, number, number> = {
    onmessage: null, onerror: null, onmessageerror: null, postMessage: vi.fn(), terminate,
  }
  const client = new OneShotWorkerClient<string, number, number>({
    label: 'Fixture', createWorker: () => worker, timeoutMs: 1000,
  })
  const send = (data: WorkerReply<number, number>) => worker.onmessage?.(new MessageEvent('message', { data }))
  return { client, worker, send, terminate }
}

describe('OneShotWorkerClient progress', () => {
  it('delivers progress, then discards late messages after cancellation', async () => {
    const { client, send, terminate, worker } = workerFixture()
    const controller = new AbortController(), onProgress = vi.fn()
    const operation = client.execute('fixture', controller.signal, { onProgress })
    send({ kind: 'progress', progress: 1 })
    expect(onProgress).toHaveBeenCalledExactlyOnceWith(1)
    expect(worker.onmessage).not.toBeNull()
    controller.abort()
    send({ kind: 'result', result: 9 })
    await expect(operation).rejects.toHaveProperty('name', 'AbortError')
    expect(terminate).toHaveBeenCalledOnce()
    expect(worker.onmessage).toBeNull()
  })

  it('completes exactly once after a detached progress report', async () => {
    const { client, send, terminate } = workerFixture()
    const onProgress = vi.fn()
    const operation = client.execute('fixture', new AbortController().signal, { onProgress })
    send({ kind: 'progress', progress: 2 })
    send({ kind: 'result', result: 3 })
    await expect(operation).resolves.toBe(3)
    expect(onProgress).toHaveBeenCalledExactlyOnceWith(2)
    expect(terminate).toHaveBeenCalledOnce()
  })
})
