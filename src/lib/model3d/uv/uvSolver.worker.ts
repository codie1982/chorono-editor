import { relaxModelUv } from './unwrap/relaxModelUv'
import { planUvQuadFlow } from './quadFlow/planUvQuadFlow'
import { unwrapModelUv } from './unwrap/unwrapModelUv'
import { planUvStitch } from './join/uvStitch'
import { planUvWeld } from './join/uvWeld'
import { planUvTransform } from './transform/planUvTransform'
import { inspectUvQuality } from './quality/inspectUvQuality'
import { planUvDensity } from './quality/planUvDensity'
import { planUvBrush } from './unwrap/planUvBrush'
import { planUvPack } from './pack/planUvPack'
import { runUvPackSearch } from './pack/runUvPackSearch'
import { planUvStack } from './pack/planUvStack'
import type { UvSolverRequest, UvSolverResult } from './uvSolverTask'

/** Deliver detached solves and throttled pack checkpoints. The owner can
 * terminate any job without writing to the project. */
self.onmessage = async (event: MessageEvent<UvSolverRequest>) => {
  const task = event.data
  try {
    const result: UvSolverResult = task.kind === 'pack-quality'
      ? { kind: 'pack-quality', update: await runUvPackSearch(task.request, task.settings, {
        report: progress => self.postMessage({ kind: 'progress', progress }),
        now: () => performance.timeOrigin + performance.now(),
        yieldControl: () => new Promise(resolve => setTimeout(resolve, 0)),
      }, task.resume) }
      : solveUvTask(task)
    self.postMessage({ kind: 'result', result })
  } catch (error) {
    self.postMessage({ kind: 'error', message: error instanceof Error ? error.message : String(error) })
  }
}

/** Dispatch specific operations while keeping worker lifecycle and transport shared. */
function solveUvTask({ kind, request }: Exclude<UvSolverRequest, { kind: 'pack-quality' }>): UvSolverResult {
  switch (kind) {
    case 'inspect': return { kind, report: inspectUvQuality(request) }
    case 'density': return { kind, solve: planUvDensity(request) }
    case 'transform': return { kind, solve: planUvTransform(request) }
    case 'unwrap': return { kind, solve: unwrapModelUv(request) }
    case 'relax': return { kind, solve: relaxModelUv(request) }
    case 'quad-flow': return { kind, solve: planUvQuadFlow(request) }
    case 'brush': return { kind, solve: planUvBrush(request) }
    case 'pack': return { kind, solve: planUvPack(request) }
    case 'stack': return { kind, solve: planUvStack(request) }
    case 'stitch': return { kind, solve: planUvStitch(request.topology, request.edges, request.options, request.pins, request.aspect) }
    case 'weld': return { kind, solve: planUvWeld(request.topology, request.selection, request.placement, request.bias, request.pins) }
  }
}
