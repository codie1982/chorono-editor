import type { ChronoScene, Layer } from '../../types'
import type { LayerLookup } from '../../scene/LayerIndex'
import { getLayerValue, type OverrideMap } from '../../evaluator'
import { resolveWorldMatrix } from '../../geometry/evaluatedWorldMatrix'
import type { EffectDefinition } from '../EffectRegistry'

/** Point sampling reads transforms only. A 2D joint follower already contains
 * the projected pose for this frame. Missing or off-camera sources contribute
 * no light. No reference to a sampled frame is stored in source or Undo. */
export function resolveFilmLights(rows:readonly EffectDefinition[],scene:ChronoScene,time:number,
  overrides:OverrideMap,index:LayerLookup): readonly EffectDefinition[] {
  if(!rows.some(r=>r.type==='filmLight'&&r.enabled&&r.params.sourceId))return rows
  return rows.map(row=>{
    if(!row.enabled || row.type!=='filmLight'||!row.params.sourceId)return row
    const target:Layer|undefined=index.get(String(row.params.sourceId))
    if(!target || target.hidden || target.type==='audio' || target.mesh2d?.spatial ||
      time<(target.startMs??0) || time>(target.endMs??Infinity) || getLayerValue(overrides,target.id,'opacity',target.opacity)<=0)
      return {...row,enabled:false}
    const point=resolveWorldMatrix(target,scene,time,overrides,index).applyToPoint({
      x:getLayerValue(overrides,target.id,'transform.anchorX',target.transform.anchorX),
      y:getLayerValue(overrides,target.id,'transform.anchorY',target.transform.anchorY),
    })
    return {...row,params:{...row.params,centerX:point.x/scene.composition.width,centerY:point.y/scene.composition.height}}
  })
}
