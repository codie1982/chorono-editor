import type { Model3DData } from '../types'
import { planModelRenderSequence, modelRenderShotSample, type ModelRenderShot } from '../render/modelRenderSequence'
import { sequenceIndex } from '../render/boxSequence/manifest'

export interface BoxShots {
  fps: number
  shots: ModelRenderShot[]
}

/** A live 2D box uses a continuous source clock. Preserve the render
 * planner's inclusive last frame and shared cut rule. Reordered or gapped
 * deliveries remain available as rendered media, never as ambiguous live cuts. */
export function boxShotPlan(data: Model3DData, input: BoxShots) {
  if (
    !Number.isFinite(input.fps) ||
    input.fps < 1 ||
    input.fps > 120 ||
    !Array.isArray(input.shots) ||
    input.shots.length > 64
  )
    throw Error('Use 1–120 fps and at most 64 camera shots.')
  const cameras = new Map(
    data.sceneObjects?.objects.filter((c) => c.kind === 'camera' && c.renderable !== false).map((c) => [c.id, c.name])
  )
  const plan = planModelRenderSequence(input.shots, cameras, 1800)
  if (plan.error) throw Error(plan.error)
  let first = 0
  for (const item of plan.items) {
    if (item.firstFrame !== first) throw Error('Camera cuts must start at zero without gaps or overlaps.')
    first += item.frameCount
  }
  return plan
}

/** Resolve on the box clock, not the running clip. Only materialized
 * frames receive an explicit view. Preserve authored source and free size. */
export function sampleBoxShot(data: Model3DData, timeMs: number) {
  if (!data.boxShots || (data.boxView && !['box-camera', 'scene-camera'].includes(data.boxView.kind))) return data
  const { items, frameCount } = boxShotPlan(data, data.boxShots)
  const index = sequenceIndex({ fps: data.boxShots.fps, frameCount, startMs: 0, shots: items }, {}, timeMs)
  const cameraId = modelRenderShotSample(items, index)!.cameraId
  return {
    ...data,
    boxView: {
      kind: 'scene-camera' as const,
      cameraId,
      ...(data.boxView?.freeSize && { freeSize: data.boxView.freeSize }),
    },
  }
}
