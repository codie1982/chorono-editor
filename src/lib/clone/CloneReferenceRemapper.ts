import type { Layer } from '../types'
import { remapDynamicMeshReferences } from '../mesh2d/surfaceMask/dynamicReferences'
import { remapPropertyExpressions } from '../expression/properties/remapPropertyExpressions'

/** Remap typed layer references within a cloned forest. Inputs are borrowed;
 * only records containing a remapped field are copied. References outside the
 * forest and asset/parameter IDs stay shared. This does not clone runtime graphs
 * or interpret arbitrary plugin strings as layer IDs. */
export function remapCloneLayerReferences(layer: Layer, ids: Readonly<Record<string, string>>): Layer {
  const ref = (id: string) => ids[id] ?? id
  const area = layer.particleEmitter?.emitter.area
  const simulation = layer.particleEmitter?.simulation
  const prototype = layer.particleEmitter?.rendering?.prototype
  return remapDynamicMeshReferences({ ...layer,
    ...(layer.strand2d?{strand2d:{...layer.strand2d,nodes:layer.strand2d.nodes.map(ref),colliders:layer.strand2d.colliders.map(c=>({...c,layerId:ref(c.layerId)}))}}:{}),
    ...(layer.surfaceMask2d ? { surfaceMask2d: { ...layer.surfaceMask2d, recipe: { ...layer.surfaceMask2d.recipe, sourceId: ref(layer.surfaceMask2d.recipe.sourceId) } } } : {}),
    ...(layer.surfaceInk2d?{surfaceInk2d:{...layer.surfaceInk2d,erasures:layer.surfaceInk2d.erasures.map(e=>({...e,footId:ref(e.footId)}))}}:{}),
    ...(layer.footContact2d?{footContact2d:{...layer.footContact2d,plants:layer.footContact2d.plants.map(p=>({...p,surfaceId:ref(p.surfaceId)})),...(layer.footContact2d.pelvis?{pelvis:{...layer.footContact2d.pelvis,layerId:ref(layer.footContact2d.pelvis.layerId)}}:{})}}:{}),
    ...(layer.mesh2d?.skin ? { mesh2d: { ...layer.mesh2d, skin: { ...layer.mesh2d.skin,
      bones: layer.mesh2d.skin.bones.map(bone => ({ ...bone, layerId: ref(bone.layerId) })),
      vertices: layer.mesh2d.skin.vertices.map(vertex => ({ ...vertex, influences: vertex.influences.map(weight => ({ ...weight, boneId: ref(weight.boneId) })) })),
      lockedBoneIds: layer.mesh2d.skin.lockedBoneIds.map(ref),
    } } } : {}),
    ...(layer.booleanOperation ? { booleanOperation: { ...layer.booleanOperation, resultLayerId: ref(layer.booleanOperation.resultLayerId),
      inputs: layer.booleanOperation.inputs.map(input => ({ ...input, layerId: ref(input.layerId) })) } } : {}),
    ...(layer.booleanResultFor ? { booleanResultFor: ref(layer.booleanResultFor) } : {}),
    ...(layer.propertyExpressions ? { propertyExpressions: remapPropertyExpressions(layer.propertyExpressions, ids) } : {}),
    ...(layer.pivotLink2d ? { pivotLink2d: { ...layer.pivotLink2d, driverId: ref(layer.pivotLink2d.driverId) } } : {}),
    ...(layer.twoBoneIK2d ? { twoBoneIK2d: ids[layer.twoBoneIK2d.lowerId] ? { ...layer.twoBoneIK2d,
      lowerId: ref(layer.twoBoneIK2d.lowerId), targetId: ref(layer.twoBoneIK2d.targetId) } : undefined } : {}),
    ...(layer.parentId ? { parentId: ref(layer.parentId) } : {}),
    ...(layer.followPath ? { followPath: { ...layer.followPath, pathLayerId: ref(layer.followPath.pathLayerId) } } : {}),
    ...(layer.effectsChain?.some(row=>row.type==='filmLight') ? { effectsChain:layer.effectsChain.map(row=>
      row.type==='filmLight' && typeof row.params.sourceId==='string' && row.params.sourceId
        ? {...row,params:{...row.params,sourceId:ref(row.params.sourceId)}}:row) } : {}),
    ...(layer.masks ? { masks: layer.masks.map(mask => ({ ...mask, maskLayerId: ref(mask.maskLayerId) })) } : {}),
    ...(layer.repeater ? { repeater: { ...layer.repeater, sourceLayerId: ref(layer.repeater.sourceLayerId) } } : {}),
    ...(layer.motionBlurBake ? { motionBlurBake: { sourceId: ref(layer.motionBlurBake.sourceId),
      trailIds: layer.motionBlurBake.trailIds.map(ref) } } : {}),
    ...(layer.motionBlur?.bakedGroupId ? { motionBlur: { ...layer.motionBlur, bakedGroupId: ref(layer.motionBlur.bakedGroupId) } } : {}),
    ...(layer.particleEmitter && (area || simulation || prototype?.kind === 'sceneLayer') ? { particleEmitter: { ...layer.particleEmitter,
      emitter: { ...layer.particleEmitter.emitter, area: { ...area,
        ...(area?.pathLayerId ? { pathLayerId: ref(area.pathLayerId) } : {}),
        ...(area?.sourceLayerId ? { sourceLayerId: ref(area.sourceLayerId) } : {}),
      } },
      ...(prototype?.kind === 'sceneLayer' ? { rendering: { ...layer.particleEmitter.rendering,
        prototype: { ...prototype, layerId: ref(prototype.layerId) },
      } } : {}),
      ...(simulation ? { simulation: { ...simulation,
        colliders: simulation.colliders.map(collider => ({ ...collider, objectId: collider.sourceKind === 'helper' ? collider.objectId : ref(collider.objectId) })),
        asset: { ...simulation.asset, parameters: Object.fromEntries(Object.entries(simulation.asset.parameters).map(([id, parameters]) => [id,
          parameters.sourceLayerId || parameters.targetLayerId ? { ...parameters,
            ...(parameters.sourceLayerId ? { sourceLayerId: ref(parameters.sourceLayerId) } : {}),
            ...(parameters.targetLayerId ? { targetLayerId: ref(parameters.targetLayerId) } : {}),
          } : parameters])) },
      } } : {}),
    } } : {}),
  }, ref)
}
