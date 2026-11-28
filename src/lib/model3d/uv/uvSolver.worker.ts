import { relaxModelUv } from './unwrap/relaxModelUv'
import { unwrapModelUv } from './unwrap/unwrapModelUv'
import { planUvStitch } from './join/uvStitch'
import { planUvWeld } from './join/uvWeld'
import { planUvTransform } from './transform/planUvTransform'
import { inspectUvQuality } from './quality/inspectUvQuality'
import { planUvDensity } from './quality/planUvDensity'
import { planUvBrush } from './unwrap/planUvBrush'
import { planUvPack } from './pack/planUvPack'
import { planUvStack } from './pack/planUvStack'
import type { UvSolverRequest, UvSolverResult } from './uvSolverTask'

/** Deliver one detached solve or a diagnostic. The owner terminates the worker. */
self.onmessage = (event: MessageEvent<UvSolverRequest>) => {
  try {
    self.postMessage({ kind: 'result', result: solveUvTask(event.data) })
  } catch (error) {
    self.postMessage({ kind: 'error', message: error instanceof Error ? error.message : String(error) })
  }
}

/** Dispatch specific operations while keeping worker lifecycle and transport shared. */
function solveUvTask({ kind, request }: UvSolverRequest): UvSolverResult {
  switch (kind) {
    case 'inspect': return { kind, report: inspectUvQuality(request) }
    case 'density': return { kind, solve: planUvDensity(request) }
    case 'transform': return { kind, solve: planUvTransform(request) }
    case 'unwrap': return { kind, solve: unwrapModelUv(request) }
    case 'relax': return { kind, solve: relaxModelUv(request) }
    case 'brush': return { kind, solve: planUvBrush(request) }
    case 'pack': return { kind, solve: planUvPack(request) }
    case 'stack': return { kind, solve: planUvStack(request) }
    case 'stitch': return { kind, solve: planUvStitch(request.topology, request.edges, request.options, request.pins, request.aspect) }
    case 'weld': return { kind, solve: planUvWeld(request.topology, request.selection, request.placement, request.bias, request.pins) }
  }
}
