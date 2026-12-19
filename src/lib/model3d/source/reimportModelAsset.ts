import { contentInstance } from '../content/modelContent'
import type { ModelContentInstance, ModelInventory } from '../content/types'
import type { Model3DData } from '../types'

/** Refresh a file-backed model whose imported node/material baselines still
 * match the file. Authored node indices, geometry edits, clips and bindings
 * remain revision-specific and require a separate Modeling source to relink.
 * A whole-model transform and independently authored primitives survive. */
export function reimportModelAsset(data: Model3DData, assetId: string, before: Pick<ModelInventory, 'revision' | 'nodes' | 'materials'>, after: ModelInventory): Model3DData {
  const affected = Object.entries(data.content?.instances ?? {}).filter(([, instance]) => instance.assetId === assetId)
  if (data.assetId !== assetId && !affected.length || before.revision === after.revision) return data
  if (!affected.length) return { ...data }
  if (data.animation || data.textureSets || data.simulation)
    throw new Error('This model uses revision-bound Modeling data. Import the replacement separately and Relink its Game Actors.')
  const instances = { ...data.content!.instances }
  const editableFields = new Set<keyof ModelContentInstance>([
    'assetId', 'revision', 'name', 'position', 'rotation', 'scale', 'nodes', 'materials', 'visible', 'frozen', 'renderable',
  ])
  for (const [id, instance] of affected) {
    const baseline = contentInstance(assetId, before)
    if (instance.revision !== before.revision || JSON.stringify(instance.nodes) !== JSON.stringify(baseline.nodes)
      || JSON.stringify(instance.materials) !== JSON.stringify(baseline.materials)
      || (Object.keys(instance) as (keyof ModelContentInstance)[]).some(key => !editableFields.has(key) && instance[key] !== undefined)
      || Object.values(data.content!.parameters).some(parameter => parameter.target.startsWith(`model3d.content.instances.${id}.`))) {
      throw new Error(`Model "${instance.name}" has revision-bound edits. Import the replacement separately and Relink its Game Actors.`)
    }
    const next = contentInstance(assetId, after)
    instances[id] = { ...instance, revision: next.revision, nodes: next.nodes, materials: next.materials }
  }
  return { ...data, content: { ...data.content!, instances } }
}
