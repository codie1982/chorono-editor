import { evaluatePolyObject } from '../poly/evaluatePolyObject'
import type { PrimitiveObject } from '../poly/primitiveSource'

/** Run the checked viewport stack on the detached temporary pose object. */
self.onmessage = (event: MessageEvent<PrimitiveObject>) => {
  try { self.postMessage({ kind: 'result', result: evaluatePolyObject(event.data) }) }
  catch (error) { self.postMessage({ kind: 'error', message: error instanceof Error ? error.message : String(error) }) }
}
