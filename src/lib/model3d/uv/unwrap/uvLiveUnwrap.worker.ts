import { moveUvPinTargets, type LiveUvUnwrapInput, type LiveUvWorkerReply, type LiveUvWorkerRequest } from './liveUvUnwrapProtocol'
import { PreparedUvUnwrap } from './unwrapModelUv'

let session: { input: LiveUvUnwrapInput; prepared: PreparedUvUnwrap } | undefined

/** Keep a prepared chart and validation-owned warm start for this gesture.
 * Terminating the private worker releases both. */
self.onmessage = (event: MessageEvent<LiveUvWorkerRequest>) => {
  const command = event.data
  let reply: LiveUvWorkerReply
  try {
    if (command.kind === 'prepare') {
      const { input } = command
      session = { input, prepared: new PreparedUvUnwrap(input.request) }
      reply = { kind: 'ready' }
    } else {
      if (!session) throw new Error('Live Unwrap charts are unavailable.')
      const { target, quality, id } = command.solve
      const pins = moveUvPinTargets(session.input.request.pins, session.input.cornerIds, target)
      reply = { kind: 'result', id, result: session.prepared.solve(pins, quality) }
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    reply = command.kind === 'prepare'
      ? { kind: 'failed', message }
      : { kind: 'invalid', id: command.solve.id, message }
  }
  self.postMessage(reply)
}
