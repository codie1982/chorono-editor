import type { ModelMaterial } from '@/lib/model3d/content/types'
import { evaluateMaterialGraph } from '@/lib/model3d/material/evaluateMaterialGraph'
import { connectMaterialPorts, DEFAULT_MATERIAL_CHECKER, DEFAULT_MATERIAL_NOISE, DEFAULT_MATERIAL_GRAPH, DEFAULT_MATERIAL_UV, materialGraphPorts, MAX_MATERIAL_GRAPH_NODES, type MaterialGraph, type MaterialGraphKind, type MaterialGraphNode, type MaterialGraphPoint, type MaterialPort, type MaterialPortRef } from '@/lib/model3d/material/materialGraph'
import { MODEL_TEXTURE_INPUTS } from '@/lib/model3d/material/materialTextureInputs'
import type { ModelTextureInputSpec } from '../texture/ModelTextureInput'
import type { ModelMaterialTarget } from './modelMaterialTarget'
import type { MaterialNodeSelection } from './ModelMaterialNodes'

export const MATERIAL_NODE_CATALOG = [
  ['material', 'Material', 'Base Color, Specular, Roughness, Metallic'],
  ['color', 'Color', 'One color output'],
  ['mix', 'Mix Color', 'Blend two color inputs'],
  ['layerStack', 'Layer Stack Output', 'Use the Texture Set on each material assignment'],
  ['bitmap', 'Bitmap', 'Sample an embedded image'],
  ['checker', 'Checker', 'Repeat a two-color grid over the mesh UVs'],
  ['noise', 'Noise', 'Generate a grayscale texture or coverage map'],
  ['uvTransform', 'UV Transform', 'Choose a UV set and place the texture'],
  ['channelExtract', 'Channel Extract', 'Separate one raw image channel'],
  ['compositeColor', 'Composite Color', 'Place a foreground texture over a background'],
  ['mask', 'Mask', 'Multiply texture alpha by a coverage map'],
  ['normalDecode', 'Normal Decode', 'Read tangent-space normals from raw RGB'],
  ['roughness', 'Roughness', 'Surface finish'],
  ['metalness', 'Metallic', 'Metallic response'],
  ['specular', 'Specular', 'Reflection intensity'],
] as const
type LibraryKind = (typeof MATERIAL_NODE_CATALOG)[number][0]
export type MaterialNodeRequest = { kind: LibraryKind } | { kind: 'image'; slot: ModelTextureInputSpec[0]; image: number }
export type MaterialEndpoint = { ref: MaterialPortRef; direction: 'in' | 'out'; type: MaterialPort['type'] }
export type MaterialNodeConnection = { origin: MaterialEndpoint; newPort: string }
export type AddMaterialNode = (request: MaterialNodeRequest, position?: MaterialGraphPoint, link?: MaterialNodeConnection) => void
export const MATERIAL_NODE_TRANSFER = 'text/x-chorono-material-node'

const v2Kinds = new Set<LibraryKind>(['layerStack', 'bitmap', 'checker', 'noise', 'uvTransform', 'channelExtract', 'compositeColor', 'mask', 'normalDecode'])

/** Convert scalar shortcuts to Number nodes and match the opposite port direction and exact type. */
export function compatibleMaterialNodePorts(kind: LibraryKind, graphVersion: MaterialGraph['version'], origin: MaterialEndpoint): readonly MaterialPort[] {
  const nodeKind: MaterialGraphKind = kind === 'roughness' || kind === 'metalness' || kind === 'specular' ? 'number' : kind
  return materialGraphPorts(nodeKind, origin.direction === 'out' ? 'input' : 'output', v2Kinds.has(kind) ? 2 : graphVersion)
    .filter(port => port.type === origin.type)
}

/** Decode only the bounded node request. Image indices are checked again against the receiving material. */
export function readMaterialNodeRequest(value: string): MaterialNodeRequest | undefined {
  if (!value || value.length > 160) return
  try {
    const request = JSON.parse(value) as MaterialNodeRequest | null
    if (request?.kind === 'image' && Number.isInteger(request.image) && request.image >= 0
      && MODEL_TEXTURE_INPUTS.some(([slot]) => slot === request.slot)) return request
    if (request && MATERIAL_NODE_CATALOG.some(([kind]) => kind === request.kind)) return request
  } catch { /* Ignore foreign or malformed drags. */ }
}

/** Identify a compatible default image for a slot, preferring its current binding. */
export function defaultMaterialImage(target: ModelMaterialTarget, [slot, , space]: ModelTextureInputSpec): number {
  const current = target.surface[slot] ?? -1
  const textures = target.textures
  if (!textures) return -1
  return textures.colorSpaces[current] === space && textures.names[current]
    ? current : textures.colorSpaces.findIndex((candidate, index) => candidate === space && !!textures.names[index])
}

/** Build a single draft patch for a library click, graph drop or context menu.
 * Position is the optional upper-left card origin in unzoomed graph pixels.
 * An optional cable and the created node are validated and published together.
 * Legacy image cards address the existing PBR slot and reuse its color-space contract. */
export function createMaterialNode(target: ModelMaterialTarget, request: MaterialNodeRequest, position?: MaterialGraphPoint, link?: MaterialNodeConnection):
  { patch: Partial<ModelMaterial>; selection: MaterialNodeSelection } | undefined {
  const graph = target.surface.graph ?? DEFAULT_MATERIAL_GRAPH
  if (request.kind === 'image') {
    if (link) return
    const input = MODEL_TEXTURE_INPUTS.find(([slot]) => slot === request.slot)
    if (!input || !target.textures?.names[request.image] || target.textures.colorSpaces[request.image] !== input[2]) return
    const layout = position ? { graph: { ...graph, positions: { ...graph.positions, [`image:${request.slot}`]: position } } } : {}
    return { patch: { [request.slot]: request.image, ...layout }, selection: { kind: 'image', slot: request.slot } }
  }
  if (graph.nodes.length >= MAX_MATERIAL_GRAPH_NODES) return
  const output = evaluateMaterialGraph(target.surface).output
  const { kind } = request
  const id = `node_${crypto.randomUUID().replaceAll('-', '')}`
  let node: MaterialGraphNode
  switch (kind) {
    case 'material': node = { id, kind, ...output }; break
    case 'color': node = { id, kind, color: output.color }; break
    case 'mix': node = { id, kind, factor: .5 }; break
    case 'bitmap': {
      const image = target.surface.map ?? -1
      const names = target.textures?.names
      if (!names?.some(Boolean)) return
      node = { id, kind, image: names[image] ? image : names.findIndex(Boolean) }
      break
    }
    case 'checker': node = { id, kind, ...DEFAULT_MATERIAL_CHECKER }; break
    case 'noise': node = { id, kind, ...DEFAULT_MATERIAL_NOISE }; break
    case 'uvTransform': node = { id, kind, transform: { ...DEFAULT_MATERIAL_UV } }; break
    case 'channelExtract': node = { id, kind, channel: 'r' }; break
    case 'compositeColor': node = { id, kind, opacity: 1 }; break
    case 'layerStack':
    case 'mask': node = { id, kind }; break
    case 'normalDecode': node = { id, kind, convention: 'opengl', strength: 1 }; break
    default: node = { id, kind: 'number', channel: kind, value: output[kind] }
  }
  const version = v2Kinds.has(kind) ? 2 : graph.version
  const layout = position ? { positions: { ...graph.positions, [id]: position } } : {}
  const added: MaterialGraph = { ...graph, version, nodes: [...graph.nodes, node], ...layout }
  let connected: MaterialGraph | undefined = added
  if (link) {
    const port = { node: id, port: link.newPort }, endpoint = link.origin.ref
    connected = link.origin.direction === 'in' ? connectMaterialPorts(added, port, endpoint) : connectMaterialPorts(added, endpoint, port)
  }
  if (connected) return { patch: { graph: connected }, selection: { kind: 'node', id } }
}
