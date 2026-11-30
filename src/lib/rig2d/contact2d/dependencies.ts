import type { Layer } from '../../types'
/** Compute the typed transform/skin dependency closure affected by one foot
 * control and optional pelvis. This rejects indirect support feedback through
 * parents, pivot followers or skinned environment geometry. IDs outside the
 * layer graph are ignored; source lists and runtime rigs are never mutated. */
export function contactDrivenIds(layers:readonly Layer[],footId:string,pelvisId?:string):ReadonlySet<string>{
  const followers=new Map<string,Set<string>>()
  const edge=(from:string|undefined,to:string)=>{if(!from)return;const set=followers.get(from)??new Set<string>();set.add(to);followers.set(from,set)}
  for(const layer of layers){edge(layer.parentId,layer.id);edge(layer.pivotLink2d?.driverId,layer.id);for(const bone of layer.mesh2d?.skin?.bones??[])edge(bone.layerId,layer.id)
    if(layer.twoBoneIK2d){edge(layer.twoBoneIK2d.targetId,layer.id);edge(layer.twoBoneIK2d.targetId,layer.twoBoneIK2d.lowerId)}}
  const pending=[footId,...(pelvisId?[pelvisId]:[])],result=new Set<string>()
  for(let i=0;i<pending.length;i++){const id=pending[i];if(result.has(id))continue;result.add(id);pending.push(...Array.from(followers.get(id)??[]))}
  return result
}
