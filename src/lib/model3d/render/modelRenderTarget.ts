import { withModelContent } from '../content/modelContent'
import type { ModelInventory } from '../content/types'
import { PRIMITIVE_SELECTION_INSTANCE } from '../modeling/poly/primitiveSource'
import type { Model3DData } from '../types'

export interface ModelRenderTarget {
  readonly mode: 'only' | 'exclude' | 'visible'
  readonly instanceId: string
  readonly nodeId: string
  readonly name: string
}

/** Set output visibility on a sampled copy. Keep hidden source objects available
 * for referenced geometry, materials and rigs. Imported selection includes the
 * whole instance. Camera and lights are outside the geometry filter. */
export function filterModelRenderTarget(data: Model3DData, target: ModelRenderTarget, inventory?: ModelInventory): Model3DData {
  const primitive = target.instanceId === PRIMITIVE_SELECTION_INSTANCE
  const source = !data.content && inventory ? withModelContent(data, inventory) : data
  const selected = primitive
    ? source.modeling?.objects.find(object => object.id === target.nodeId)
    : source.content?.instances[target.instanceId]
  if (!selected || selected.renderable === false) throw new Error(`The render model “${target.name}” is missing or disabled for output.`)

  // Visible Mask samples the original scene, including all occluders.
  if (target.mode === 'visible') return data
  const keep = (matches: boolean) => target.mode === 'only' ? matches : !matches
  const instances = source.content && Object.fromEntries(Object.entries(source.content.instances).map(([id, instance]) =>
    [id, keep(!primitive && id === target.instanceId) ? instance : { ...instance, renderable: false }]))
  return {
    ...source,
    content: source.content && instances ? { ...source.content, instances } : source.content,
    modeling: source.modeling && { ...source.modeling, objects: source.modeling.objects.map(object =>
      keep(primitive && object.id === target.nodeId) ? object : { ...object, renderable: false }) },
    shapes: source.shapes && target.mode === 'only'
      ? { ...source.shapes, objects: source.shapes.objects.map(object => ({ ...object, renderable: false })) } : source.shapes,
  }
}
