import type { ChronoScene, Layer } from '../../types'
import { getLayerValue, type OverrideMap } from '../../evaluator'
import { SpatialFrame, hasSpatial25D } from '../../depth25d/SpatialFrame'
import { resolvePlanarDisplayTransform } from '../resolveDisplayTransform'
const frames=new WeakMap<ChronoScene,WeakMap<OverrideMap,{timeMs:number;frame:SpatialFrame}>>()
/** Compose the domain's pure spatial math with the existing planar path/rig
 * evaluator. Cache is weak and frame-local; no source or GPU buffers are owned. */
export function spatialFrame(scene:ChronoScene,overrides:OverrideMap,timeMs=0):SpatialFrame|null {
  if(!hasSpatial25D(scene))return null
  let map=frames.get(scene);if(!map){map=new WeakMap();frames.set(scene,map)}
  let cached=map.get(overrides)
  if(!cached||cached.timeMs!==timeMs){const frame=new SpatialFrame(scene,overrides,(layer:Layer)=>({...layer.transform,...resolvePlanarDisplayTransform(layer,scene,timeMs,overrides),
    anchorX:getLayerValue(overrides,layer.id,'transform.anchorX',layer.transform.anchorX),anchorY:getLayerValue(overrides,layer.id,'transform.anchorY',layer.transform.anchorY)}));cached={timeMs,frame};map.set(overrides,cached)}
  return cached.frame
}
