import type { ChronoScene } from '../../types'
import type { OverrideMap } from '../../evaluator'
import { evaluateSceneFrame } from '../../runtime/evaluateSceneFrame'
import { prepareRenderFrame } from '../../render/prepareRenderFrame'
import { modelChannels, sampleModelChannel } from './modelChannels'
import { primitiveRenderPath } from './modelPrimitiveChannels'
import { sceneCameraRenderPath } from './modelSceneCameraChannels'

/** Evaluate the selected private clip at local milliseconds using the same
 * channel mapping for inspection and offline samples. Optional overrides
 * supply the interactive crossfade pose. Inputs are borrowed. */
export function evaluateModelDetailFrame(scene: ChronoScene, ownerId: string, timeMs: number, baseOverrides?: OverrideMap) {
  const timeline = scene.timelines[0]
  const data = scene.layers[0].model3d!
  const evaluated = evaluateSceneFrame(scene, timeMs, { baseOverrides, externalTime: timeline
    ? { timelineId: timeline.id, localTimeMs: timeMs } : undefined }).overrides
  let overrides = evaluated
  for (const path of modelChannels(data)) {
    const target = `layers.${ownerId}.${path}`
    if (!overrides.has(target)) continue
    const sampled = sampleModelChannel(path, overrides.get(target))
    const renderTarget = `layers.${ownerId}.${sceneCameraRenderPath(data, primitiveRenderPath(data, path))}`
    if (renderTarget === target && Object.is(sampled, overrides.get(target))) continue
    if (overrides === evaluated) overrides = new Map(evaluated)
    if (renderTarget !== target) overrides.delete(target)
    overrides.set(renderTarget, sampled)
  }
  return { overrides, layer: prepareRenderFrame(scene, timeMs, overrides).scene.layers[0] }
}
