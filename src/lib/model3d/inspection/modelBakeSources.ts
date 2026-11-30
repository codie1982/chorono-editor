import type { Model3DData, Model3DResource } from '../types'
import { PRIMITIVE_SELECTION_INSTANCE } from '../modeling/poly/primitiveSource'
import type { ModelResourceLookup, ModelTextureSurfaceTarget, ModelUvFaceTarget } from './types'

export interface ModelBakeSourceChoice {
  readonly id: string
  readonly label: string
  readonly mesh: ModelUvFaceTarget
}

/** Enumerate exact authored and decoded meshes, including hidden high meshes.
 * The target mesh is excluded before building UI choices. A high mesh need
 * not have its own UVs. IDs are volume- and pose-independent editor keys. */
export function modelBakeSources(data: Model3DData, primary: Model3DResource, lookup: ModelResourceLookup,
  target: ModelTextureSurfaceTarget): ModelBakeSourceChoice[] {
  const choices: ModelBakeSourceChoice[] = []
  const include = (label: string, mesh: ModelUvFaceTarget) => {
    if (mesh.instanceId === target.instanceId && mesh.nodeId === target.nodeId && mesh.meshId === target.meshId) return
    choices.push({ id: JSON.stringify([mesh.instanceId, mesh.nodeId, mesh.meshId]), label, mesh })
  }
  for (const object of data.modeling?.objects ?? [])
    include(object.name, { instanceId: PRIMITIVE_SELECTION_INSTANCE, nodeId: object.id })
  const instances = data.content ? Object.entries(data.content.instances) : [['primary', undefined]] as const
  for (const [instanceId, instance] of instances) {
    const inventory = (instanceId === 'primary' ? primary : lookup(instance?.assetId ?? ''))?.inventory
    for (const node of inventory?.nodes ?? []) {
      const meshes = inventory?.uvMeshes?.[node.id] ?? []
      for (const item of meshes) {
        const display = instanceId === 'primary' || !instance ? node.name : `${instance.name} / ${node.name}`
        if (item.triangleCount > 0) include(meshes.length === 1 ? display : `${display} / ${item.id}`, { instanceId, nodeId: node.id, meshId: item.id })
      }
    }
  }
  return choices
}
