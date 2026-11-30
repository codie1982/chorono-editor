import { describe, expect, it, vi } from 'vitest'
import { LiveUvUnwrapClient, type LiveUvSolveEvent } from './LiveUvUnwrapClient'
import type { LiveUvWorkerReply, LiveUvWorkerRequest } from './liveUvUnwrapProtocol'
import type { UvUnwrapResult } from './unwrapModelUv'

/** Drive the same worker protocol with explicit reply ordering. */
function harness() {
  const sent: LiveUvWorkerRequest[] = [], received: LiveUvSolveEvent[] = []
  const worker = {
    onmessage: null as ((event: MessageEvent<LiveUvWorkerReply>) => void) | null,
    onmessageerror: null,
    onerror: null,
    postMessage: (message: LiveUvWorkerRequest) => sent.push(message),
    terminate: vi.fn(),
  }
  const topology = { faces: new Map(), points: new Map(), edges: new Map(), islands: new Map(), faceIsland: new Map(),
    seams: new Set<string>(), cuts: new Set<string>() }
  const client = new LiveUvUnwrapClient({
    request: { topology, faceIds: ['f0'], pins: { h0: { uv: [0, 0] } }, autoCut: true }, cornerIds: ['h0'],
  }, event => received.push(event), () => worker)
  return { client, worker, sent, received, reply: (data: LiveUvWorkerReply) => worker.onmessage?.(new MessageEvent('message', { data })) }
}
const result: UvUnwrapResult = { corners: {}, cuts: [], chartCount: 1, convexCharts: 0, iterations: 0, converged: true }

describe('Live UV worker ownership', () => {
  it('coalesces movements and publishes only the latest final result', () => {
    const { client, sent, received, reply, worker } = harness()
    const first = client.update([.1, .1], 'interactive')
    expect(sent.map(message => message.kind)).toEqual(['prepare'])
    reply({ kind: 'ready' })
    client.update([.2, .1], 'interactive')
    const final = client.update([.3, .1], 'final')
    reply({ kind: 'result', id: first, result })
    expect(received).toEqual([])
    expect(sent[2]).toMatchObject({ kind: 'solve', solve: { id: final, quality: 'final', target: [.3, .1] } })
    reply({ kind: 'invalid', id: first, message: 'stale' })
    expect(received).toEqual([])
    reply({ kind: 'result', id: final, result })
    expect(received).toEqual([{ kind: 'result', solve: { id: final, target: [.3, .1], quality: 'final' }, result }])
    client.dispose()
    expect(worker.terminate).toHaveBeenCalledTimes(1)
  })

  it('ignores callbacks after cancellation and terminates work once', () => {
    const { client, worker, reply, received } = harness()
    reply({ kind: 'ready' })
    const id = client.update([.2, .3], 'final')
    const callback = worker.onmessage
    client.dispose()
    callback?.(new MessageEvent('message', { data: { kind: 'result', id, result } }))
    client.dispose()
    expect(received).toEqual([])
    expect(worker.terminate).toHaveBeenCalledTimes(1)
  })
})
