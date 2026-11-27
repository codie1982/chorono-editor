import { unwrapModelUv, type UvUnwrapRequest } from './unwrapModelUv'

/** Deliver one detached result or a diagnostic. The owner terminates the worker. */
self.onmessage = (event: MessageEvent<UvUnwrapRequest>) => {
  try {
    self.postMessage({ kind: 'result', result: unwrapModelUv(event.data) })
  } catch (error) {
    self.postMessage({ kind: 'error', message: error instanceof Error ? error.message : String(error) })
  }
}
