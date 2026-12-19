import { sampleBoxShot } from '../model3d/animation/boxShots'
import type { ParamValueMap } from '../runtime/paramResolver'
import type { ChronoScene } from '../types'
import type { OverrideMap } from '../evaluator'
import { evaluateSceneFrame } from '../runtime/evaluateSceneFrame'
import { layerRegistry } from '../registry'
import { LayerIndex } from '../scene/LayerIndex'
import { materializeRenderScene } from './materializeOverrides'
import { RenderSchemaResolver } from './RenderSchemaResolver'

/** Shared canonical schema preparation; no scene/history is retained. */
export const renderSchemas = new RenderSchemaResolver(layer => layerRegistry.findForLayer(layer) ?? layerRegistry.get(layer.type)).resolve

/** Evaluate/materialize one immutable render snapshot in composition ms. Used by
 * resource preparation and actual drawing, preserving instance/property clamps.
 * Supplied live runtime overrides are borrowed, never replaced by a second tick. */
export function prepareRenderFrame(sourceScene: ChronoScene, timeMs: number, supplied?: OverrideMap, paramValues?: ParamValueMap) {
  const overrides = supplied ?? evaluateSceneFrame(sourceScene, timeMs, { paramValues }).overrides
  const frame = materializeRenderScene(sourceScene, overrides, renderSchemas)
  const scene=frame.layers.some(l=>l.model3d?.boxShots)?{...frame,layers:frame.layers.map(layer=>layer.model3d?.boxShots?
    {...layer,model3d:sampleBoxShot(layer.model3d,timeMs-(layer.startMs??0))}:layer)}:frame
  return { sourceScene, scene, timeMs, overrides, index: new LayerIndex(scene.layers) }
}
