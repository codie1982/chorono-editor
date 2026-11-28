import { isSpatialMeshModifierType } from '../../mesh2d/spatial25d/types'
import type { ModifierRecord } from '../../modifiers/types'
import type { Layer } from '../../types'
import { uid } from '../../spline/util/uid'

/** Continue the enabled tail Edit Mesh or reserve a new id. The stack changes
 * only when the caller commits a successful geometry edit. */
export function meshEditStageId(layer: Layer): string {
  const records=layer.modifierStack?.modifiers??[]
  const last = records[planarMeshEditEnd(records)-1]
  return last?.type === 'meshTransform' && last.enabled ? last.id : uid('mesh-edit')
}

/** Planar editing ends before the deferred spatial suffix. Existing stacks
 * without spatial records retain their exact tail-stage semantics. */
export function planarMeshEditEnd(records:readonly ModifierRecord[]):number{
  const index=records.findIndex(r=>isSpatialMeshModifierType(r.type))
  return index<0?records.length:index
}
/** Replace an existing planar tail in place or insert a new one immediately
 * before the spatial suffix, preserving stable modifier IDs and operation order. */
export function withPlanarMeshEdit(records:readonly ModifierRecord[],previous:ModifierRecord|undefined,record:ModifierRecord):readonly ModifierRecord[]{
  if(previous)return records.map(r=>r.id===previous.id?record:r)
  const end=planarMeshEditEnd(records);return [...records.slice(0,end),record,...records.slice(end)]
}
