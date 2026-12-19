import type { ChronoScene } from '../../types'
import { removeModelSceneObjects } from '../../model3d/source/modelSceneDeletion'
import { renameModelSceneObject } from '../../model3d/source/modelSceneRename'
import { removeModelObjectTracks } from '../../model3d/animation/removeInstanceTracks'
import { assertModelSourceDrivers } from '../detail/ModelSourceDrivers'
import { editableModelOwner, makeModel3DContentCommand } from './Model3DContentCommand'
import type { ModelTreeVisibility } from '../../model3d/inspection/modelSceneTree'
import { PRIMITIVE_SELECTION_INSTANCE } from '../../model3d/modeling/poly/primitiveSource'
import { SCENE_OBJECT_SELECTION_INSTANCE } from '../../model3d/source/modelSceneObjects'
import { SHAPE_SELECTION_INSTANCE } from '../../model3d/modeling/creation/nativeShapeSource'

export type HierarchyEdit = { kind: ModelTreeVisibility['kind']; objectId:string; instanceId?:string } &
  ({operation:'rename'; name:string}|{operation:'remove'})

/** Resolve the exact tree occurrence, never a display name. A node rename
 * only changes the instance override. An individual imported node cannot be
 * deleted independently of its asset. Preserve all authored dependencies. */
export function hierarchyCommand(scene: ChronoScene, ownerId:string, edit:HierarchyEdit) {
  const {layer,model} = editableModelOwner(scene,ownerId)
  const {objectId:id,kind}=edit
  const instanceId=kind==='instance'?id:kind==='node'?edit.instanceId:
    kind==='primitive'?PRIMITIVE_SELECTION_INSTANCE:kind==='shape'?SHAPE_SELECTION_INSTANCE:SCENE_OBJECT_SELECTION_INSTANCE
  if (!instanceId || (kind!=='node' && edit.instanceId!==undefined)) throw Error('Supply instanceId only for a node.')
  const instance=model.content?.instances[instanceId]
  const source=kind==='instance'?instance:kind==='node'?instance?.nodes[id]:
    kind==='primitive'?model.modeling?.objects.find(o=>o.id===id):
    kind==='shape'?model.shapes?.objects.find(o=>o.id===id):model.sceneObjects?.objects.find(o=>o.kind===kind && o.id===id)
  if (!source || source.frozen || instance?.frozen) throw Error('Choose an existing, unfrozen 3D object.')
  if (edit.operation==='rename') return makeModel3DContentCommand(scene,ownerId,'Rename 3D object',data=>
    renameModelSceneObject(data,{kind,instanceId,nodeId:id,visible:source.visible!==false},edit.name))
  if (kind==='node') throw Error('Imported nodes are part of their source asset.')
  const targets={instanceIds:kind==='instance'?[id]:[],primitiveIds:kind==='primitive'?[id]:[],
    shapeIds:kind==='shape'?[id]:[],sceneObjectIds:kind==='camera'||kind==='light'?[id]:[]}
  const clips=model.animation?.clips ?? []
  if (removeModelObjectTracks(clips,targets.instanceIds,targets.primitiveIds,targets.sceneObjectIds).some((clip,i)=>clip!==clips[i]))
    throw Error('Remove the owning clip tracks before deleting this object.')
  return makeModel3DContentCommand(scene,ownerId,'Remove 3D object',data=>{
    const next=removeModelSceneObjects(data,targets)
    if (JSON.stringify(data.wires)!==JSON.stringify(next.wires) ||
        JSON.stringify(data.content?.parameters)!==JSON.stringify(next.content?.parameters))
      throw Error('Detach dependent parameters or wires first.')
    assertModelSourceDrivers(scene,layer,{...layer,model3d:next})
    return next
  })
}
