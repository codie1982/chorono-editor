import type { Layer } from '../types'
import { remapPropertyExpressions } from '../expression/properties/remapPropertyExpressions'

/** Remap typed layer references within a cloned forest. Inputs are borrowed;
 * only records containing a remapped field are copied. References outside the
 * forest and asset/parameter IDs stay shared. This does not clone runtime graphs
 * or interpret arbitrary plugin strings as layer IDs. */
export function remapCloneLayerReferences(layer: Layer, ids: Readonly<Record<string, string>>): Layer {
  const ref = (id: string) => ids[id] ?? id
  const area = layer.particleEmitter?.emitter.area
  const simulation = layer.particleEmitter?.simulation
  return { ...layer,
    ...(layer.booleanOperation ? { booleanOperation: { ...layer.booleanOperation, resultLayerId: ref(layer.booleanOperation.resultLayerId),
      inputs: layer.booleanOperation.inputs.map(input => ({ ...input, layerId: ref(input.layerId) })) } } : {}),
    ...(layer.booleanResultFor ? { booleanResultFor: ref(layer.booleanResultFor) } : {}),
    ...(layer.propertyExpressions ? { propertyExpressions: remapPropertyExpressions(layer.propertyExpressions, ids) } : {}),
    ...(layer.pivotLink2d ? { pivotLink2d: { ...layer.pivotLink2d, driverId: ref(layer.pivotLink2d.driverId) } } : {}),
    ...(layer.twoBoneIK2d ? { twoBoneIK2d: ids[layer.twoBoneIK2d.lowerId] ? { ...layer.twoBoneIK2d,
      lowerId: ref(layer.twoBoneIK2d.lowerId), targetId: ref(layer.twoBoneIK2d.targetId) } : undefined } : {}),
    ...(layer.parentId ? { parentId: ref(layer.parentId) } : {}),
    ...(layer.followPath ? { followPath: { ...layer.followPath, pathLayerId: ref(layer.followPath.pathLayerId) } } : {}),
    ...(layer.masks ? { masks: layer.masks.map(mask => ({ ...mask, maskLayerId: ref(mask.maskLayerId) })) } : {}),
    ...(layer.repeater ? { repeater: { ...layer.repeater, sourceLayerId: ref(layer.repeater.sourceLayerId) } } : {}),
    ...(layer.motionBlur?.bakedGroupId ? { motionBlur: { ...layer.motionBlur, bakedGroupId: ref(layer.motionBlur.bakedGroupId) } } : {}),
    ...(layer.particleEmitter && (area || simulation) ? { particleEmitter: { ...layer.particleEmitter,
      emitter: { ...layer.particleEmitter.emitter, area: { ...area,
        ...(area?.pathLayerId ? { pathLayerId: ref(area.pathLayerId) } : {}),
        ...(area?.sourceLayerId ? { sourceLayerId: ref(area.sourceLayerId) } : {}),
      } },
      ...(simulation ? { simulation: { ...simulation,
        colliders: simulation.colliders.map(collider => ({ ...collider, objectId: ref(collider.objectId) })),
        asset: { ...simulation.asset, parameters: Object.fromEntries(Object.entries(simulation.asset.parameters).map(([id, parameters]) => [id,
          parameters.sourceLayerId ? { ...parameters, sourceLayerId: ref(parameters.sourceLayerId) } : parameters])) },
      } } : {}),
    } } : {}),
  }
}
