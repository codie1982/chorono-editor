import type { ModelInventory } from '../content/types'
import type { Model3DData } from '../types'
import { updatePrimitive } from '../modeling/poly/primitiveSource'
import { primitiveSlotSurface } from '../modeling/poly/primitiveMaterialSlots'
import { explicitModelBaseColorImage, modelTextureSet, writeModelTextureSet, type ModelTextureAssignment } from '../texture/modelTextureSets'
import { boundMaterialId, importedMaterialSurface } from './importedMaterialBindings'
import { connectMaterialPorts, DEFAULT_MATERIAL_GRAPH, MAX_MATERIAL_GRAPH_NODES, materialStackFallbackPort, sameMaterialPort, type MaterialGraph, type MaterialTexturePortId } from './materialGraph'

const baseColor = { node: 'output', port: 'map' }

/** Link the assignment sampler and preserve any authored map as its fallback. */
function connectImage(graph: MaterialGraph): MaterialGraph {
  const previous = graph.links.find(link => sameMaterialPort(link.to, baseColor))
  if (previous && graph.nodes.some(node => node.id === previous.from.node && node.kind === 'projectImage')) return graph
  const unconnected = graph.nodes.find(node => node.kind === 'projectImage'
    && !graph.links.some(link => link.from.node === node.id || link.to.node === node.id))
  if (!unconnected && graph.nodes.length >= MAX_MATERIAL_GRAPH_NODES) throw new Error('Remove an unused material node before adding an Image Texture.')
  const image = unconnected ?? { kind: 'projectImage' as const, id: `node_${crypto.randomUUID().replaceAll('-', '')}` }
  const basis: MaterialGraph = { ...graph, version: 2, nodes: unconnected ? graph.nodes : [...graph.nodes, image] }
  const fallback = previous ? connectMaterialPorts(basis, previous.from, { node: image.id, port: 'fallback' }) : basis
  const linked = fallback && connectMaterialPorts(fallback, { node: image.id, port: 'image' }, baseColor)
  if (!linked) throw new Error('The Image Texture could not be linked to Base Color Map.')
  return linked
}

/** Bind this assignment's existing Texture Set image to its surface graph.
 * The node samples the calling slot's image and UV channel, so shared
 * material users keep their own sources or the former graph map. The texture
 * asset and both graph links belong to the caller's one validated command. */
export function linkModelBaseColorImage(data: Model3DData, target: ModelTextureAssignment, inventory?: ModelInventory): Model3DData {
  const set = modelTextureSet(data, target)
  if (!set || !explicitModelBaseColorImage(set)) return data
  const prepared = set.baseColorFromGraph ? data : writeModelTextureSet(data, target, { ...set, baseColorFromGraph: true })
  return updateAssignmentGraph(prepared, target, inventory, connectImage)
}

/** Keep the previous graph input as fallback for users with no assigned image.
 * The current UV mesh samples its own set and uses the type of the exact sink. */
export function linkModelTextureInput(data: Model3DData, target: ModelTextureAssignment,
  port: MaterialTexturePortId, inventory?: ModelInventory): Model3DData {
  if (port === 'map') return linkModelBaseColorImage(data, target, inventory)
  if (!modelTextureSet(data, target)?.images[port]) return data
  return updateAssignmentGraph(data, target, inventory, graph => {
    const to = { node: 'output', port }
    const previous = graph.links.find(link => sameMaterialPort(link.to, to))
    if (previous?.from.port === port && graph.nodes.some(node => node.id === previous.from.node && node.kind === 'layerStack')) return graph
    const input = materialStackFallbackPort(port)
    const reusable = previous ? undefined : graph.nodes.find(node => node.kind === 'layerStack' && !graph.links.some(link =>
      sameMaterialPort(link.from, { node: node.id, port }) || sameMaterialPort(link.to, { node: node.id, port: input })))
    if (!reusable && graph.nodes.length >= MAX_MATERIAL_GRAPH_NODES) throw new Error('Remove an unused material node before linking a texture.')
    const stack = reusable ?? { kind: 'layerStack' as const, id: `node_${crypto.randomUUID().replaceAll('-', '')}` }
    const basis: MaterialGraph = { ...graph, version: 2, nodes: reusable ? graph.nodes : [...graph.nodes, stack] }
    const fallback = previous ? connectMaterialPorts(basis, previous.from, { node: stack.id, port: input }) : basis
    const linked = fallback && connectMaterialPorts(fallback, { node: stack.id, port }, to)
    if (!linked) throw new Error('The assignment-local texture could not be linked to this material input.')
    return linked
  })
}

/** Edit the authored material source resolved from a revision-bound slot. */
function updateAssignmentGraph(prepared: Model3DData, target: ModelTextureAssignment, inventory: ModelInventory | undefined,
  edit: (graph: MaterialGraph) => MaterialGraph): Model3DData {
  if (target.kind === 'primitive') {
    const modeling = prepared.modeling
    const object = modeling?.objects.find(item => item.id === target.objectId)
    if (!modeling || !object) throw new Error('The material object is unavailable.')
    const materialId = object.materialSlots?.[target.slotId]
    const asset = materialId && modeling.materials?.[materialId]
    const before = primitiveSlotSurface(modeling, object, target.slotId).graph
    const graph = edit(before ?? DEFAULT_MATERIAL_GRAPH)
    if (graph === before) return prepared
    if (!materialId || !asset) return updatePrimitive(prepared, object.id, item => ({ ...item, material: { ...item.material, graph } }))
    return { ...prepared, modeling: { ...modeling, materials: { ...modeling.materials, [materialId]: { ...asset, surface: { ...asset.surface, graph } } } } }
  }

  const content = prepared.content
  const instance = content?.instances[target.instanceId]
  const slot = inventory?.materialSlots?.[target.nodeId]?.find(item => item.id === target.slotId && item.meshId === target.meshId)
  if (!content || !instance || !inventory || !slot || inventory.revision !== target.revision)
    throw new Error('The imported material slot is unavailable.')
  const id = boundMaterialId(instance, target.nodeId, slot)
  const surface = importedMaterialSurface(instance, inventory, id)
  if (!surface) throw new Error('The material is unavailable.')
  const graph = edit(surface.graph ?? DEFAULT_MATERIAL_GRAPH)
  if (graph === surface.graph) return prepared
  return { ...prepared, content: { ...content, instances: { ...content.instances,
    [target.instanceId]: { ...instance, materials: { ...instance.materials, [id]: { ...surface, graph } } } } } }
}
