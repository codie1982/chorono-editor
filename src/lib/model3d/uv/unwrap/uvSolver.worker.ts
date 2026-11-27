import { relaxModelUv } from './relaxModelUv'
import { unwrapModelUv } from './unwrapModelUv'
import type { UvSolverRequest, UvSolverResult } from './uvSolverTask'

/** Deliver one detached solve or a diagnostic. The owner terminates the worker. */
self.onmessage = (event: MessageEvent<UvSolverRequest>) => {
  try {
    const { kind, request } = event.data
    const result: UvSolverResult = kind === 'relax'
      ? { kind, solve: relaxModelUv(request) }
      : { kind, solve: unwrapModelUv(request) }
    self.postMessage({ kind: 'result', result })
  } catch (error) {
    self.postMessage({ kind: 'error', message: error instanceof Error ? error.message : String(error) })
  }
}
