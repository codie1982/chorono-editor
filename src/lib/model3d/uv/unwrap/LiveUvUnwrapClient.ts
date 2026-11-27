import type { UvPoint } from '../modelUvChannels'
import type { LiveUvUnwrapInput, LiveUvWorkerReply, LiveUvWorkerRequest, UvPinSolve } from './liveUvUnwrapProtocol'
import type { UvSolveQuality } from './sparseLeastSquares'
import type { UvUnwrapResult } from './unwrapModelUv'

interface LiveUvWorkerHandle {
  onmessage: ((event: MessageEvent<LiveUvWorkerReply>) => void) | null
  onmessageerror: ((event: MessageEvent) => void) | null
  onerror: ((event: ErrorEvent) => void) | null
  postMessage(request: LiveUvWorkerRequest): void
  terminate(): void
}

export type LiveUvSolveEvent =
  | { kind: 'result'; solve: UvPinSolve; result: UvUnwrapResult }
  | { kind: 'invalid'; solve: UvPinSolve; message: string }
  | { kind: 'failed'; message: string }

/** One prepared worker owned by a private Live Unwrap session. Keep at most
 * one solve in flight and one newest desired target. Old replies never reach
 * the authoring transaction. Dispose terminates preparation or solving. */
export class LiveUvUnwrapClient {
  private worker?: LiveUvWorkerHandle
  private deadline?: ReturnType<typeof setTimeout>
  private ready = false
  private counter = 0
  private latest?: UvPinSolve
  private inFlight?: UvPinSolve

  constructor(input: LiveUvUnwrapInput, private readonly receive: (event: LiveUvSolveEvent) => void,
    createWorker: () => LiveUvWorkerHandle = () => new Worker(new URL('./uvLiveUnwrap.worker.ts', import.meta.url))) {
    const worker = createWorker()
    this.worker = worker
    worker.onmessage = event => this.onReply(event.data)
    worker.onerror = event => this.fail(event.message || 'Live Unwrap worker failed.')
    worker.onmessageerror = () => this.fail('Live Unwrap worker response could not be decoded.')
    // Creation errors belong to the caller, which has not published a session yet.
    try {
      worker.postMessage({ kind: 'prepare', input })
      this.armDeadline()
    } catch (error) {
      this.dispose()
      throw error
    }
  }

  /** Request the newest sample. Final release supersedes interactive work. */
  update(target: UvPoint, quality: UvSolveQuality): number {
    const id = ++this.counter
    this.latest = { id, target, quality }
    this.pump()
    return id
  }

  /** Release native worker memory and make late callbacks inert. */
  dispose(): void {
    clearTimeout(this.deadline)
    const worker = this.worker
    this.worker = undefined
    this.latest = undefined
    this.inFlight = undefined
    if (!worker) return
    worker.onmessage = worker.onmessageerror = worker.onerror = null
    worker.terminate()
  }

  /** Start only the newest queued target once the prepared worker is idle. */
  private pump() {
    const { worker, latest } = this
    if (!worker || !this.ready || this.inFlight || !latest) return
    this.inFlight = latest
    try {
      worker.postMessage({ kind: 'solve', solve: latest })
      this.armDeadline()
    } catch (error) { this.fail(error instanceof Error ? error.message : String(error)) }
  }

  /** Acknowledge only the currently owned solve and skip stale display writes. */
  private onReply(reply: LiveUvWorkerReply) {
    if (!this.worker) return
    if (reply.kind === 'failed') { this.fail(reply.message); return }
    if (reply.kind === 'ready') {
      if (this.ready) return
      clearTimeout(this.deadline)
      this.ready = true
      this.pump()
      return
    }
    const solve = this.inFlight
    if (!solve || reply.id !== solve.id) return
    clearTimeout(this.deadline)
    this.inFlight = undefined
    if (this.latest?.id === solve.id) {
      this.latest = undefined
      this.receive(reply.kind === 'result'
        ? { kind: 'result', solve, result: reply.result }
        : { kind: 'invalid', solve, message: reply.message })
    }
    this.pump()
  }

  /** Bound every initialization or solve, including one that never replies. */
  private armDeadline() {
    clearTimeout(this.deadline)
    this.deadline = setTimeout(() => this.fail('Live Unwrap exceeded its 15-second worker deadline.'), 15000)
  }

  /** Tear down failed native work before reporting the diagnostic. */
  private fail(message: string) {
    if (!this.worker) return
    this.dispose()
    this.receive({ kind: 'failed', message })
  }
}
