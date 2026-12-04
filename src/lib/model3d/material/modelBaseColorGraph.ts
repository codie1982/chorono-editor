import type { ModelInventory } from '../content/types'
import type { Model3DData } from '../types'
import { updatePrimitive } from '../modeling/poly/primitiveSource'
import { primitiveSlotSurface } from '../modeling/poly/primitiveMaterialSlots'
import { explicitModelBaseColorImage, modelTextureSet, writeModelTextureSet, type ModelTextureAssignment } from '../texture/modelTextureSets'
import { boundMaterialId, importedMaterialSurface } from './importedMaterialBindings'
import { connectMaterialPorts, DEFAULT_MATERIAL_GRAPH, MAX_MATERIAL_GRAPH_NODES, sameMaterialPort, type MaterialGraph } from './materialGraph'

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

  if (target.kind === 'primitive') {
    const modeling = prepared.modeling
    const object = modeling?.objects.find(item => item.id === target.objectId)
    if (!modeling || !object) throw new Error('The material object is unavailable.')
    const materialId = object.materialSlots?.[target.slotId]
    const asset = materialId && modeling.materials?.[materialId]
    const before = primitiveSlotSurface(modeling, object, target.slotId).graph
    const graph = connectImage(before ?? DEFAULT_MATERIAL_GRAPH)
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
  if (!surface) throw new Error('The Base Color material is unavailable.')
  const graph = connectImage(surface.graph ?? DEFAULT_MATERIAL_GRAPH)
  if (graph === surface.graph) return prepared
  return { ...prepared, content: { ...content, instances: { ...content.instances,
    [target.instanceId]: { ...instance, materials: { ...instance.materials, [id]: { ...surface, graph } } } } } }
}
