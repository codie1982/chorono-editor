import type { ActionRegistry } from '@/lib/ai/ActionRegistry'
import { Matrix2D } from '@/lib/geometry/Matrix2D'
import { MeshComponentSelection, type MeshComponentMode } from '@/lib/geometry/mesh2d/selection/MeshComponentSelection'
import type { MeshPathMode } from '@/lib/geometry/mesh2d/selection/MeshSelectionRoutes'
import { defaultMeshSoftSelection, meshSoftWeights, type MeshSoftSelection } from '@/lib/geometry/mesh2d/selection/meshSoftSelection'
import type { Layer } from '@/lib/types'
import { meshFaceSourceHint } from '../modifiers/meshSelectionScope'

const modes = ['vertex', 'edge', 'border', 'face', 'object'] as const
const id = { type: 'string', minLength: 1, description: 'Stable identifier from get_scene or a prior selection query.' }
const ids = { type: 'array', minItems: 1, uniqueItems: true, items: id, description: 'Unique stable component IDs for this selection mode.' }
export const meshSoftSelectionSchema = { type: 'object', additionalProperties: false,
  description: 'Optional native falloff for adjacent vertices. Omitted values use the default curve.', properties: {
  falloff: { type: 'number', minimum: .01, description: 'Influence reaches zero at this distance in mesh-local pixels.' },
  pinch: { type: 'number', minimum: -1, maximum: 1, description: 'Adjust the quartic falloff exponent. Zero leaves the default shape.' },
  bubble: { type: 'number', minimum: -1, maximum: 1, description: 'Raise or lower intermediate weights. Selected vertices stay at full weight.' },
} }
export type MeshSoftOptions = Partial<Omit<MeshSoftSelection, 'enabled'>>
type SelectionMode = typeof modes[number]
type SelectionQuery = { kind: 'all'; mode: SelectionMode }
  | { kind: 'range'; mode: 'edge' | 'face'; fromId: string; toId: string; path?: MeshPathMode }
  | { kind: 'resolve'; mode: SelectionMode; ids: string[]; softSelection?: MeshSoftOptions }

/** Build the same logical selection and legacy-grid interpretation as Mesh Edit. */
export function localMeshSelection(layer: Layer): MeshComponentSelection {
  if (layer.type !== 'mesh2d' || !layer.mesh2d) throw new Error('Choose a Mesh2D layer.')
  return new MeshComponentSelection(layer.mesh2d.geometry, Matrix2D.identity(), meshFaceSourceHint(layer))
}

/** Compute the native Soft Selection profile without touching viewport settings. */
export function authoredMeshSoftWeights(layer: Layer, vertexIds: readonly string[], options: MeshSoftOptions) {
  const geometry = layer.mesh2d!.geometry
  const current = new Set(geometry.topology.vertexIds)
  if (vertexIds.some(id => !current.has(id))) throw new Error('A selected mesh vertex no longer exists.')
  return meshSoftWeights(geometry, vertexIds, { ...defaultMeshSoftSelection, ...options, enabled: true })
}

/** Read exact stable component IDs, logical routes or mesh-local deformation
 * weights. Nothing is selected in the editor or stored in the document. */
export function registerMesh2DSelectionActions(registry: ActionRegistry): void {
  registry.register({
    id: 'geometry.getMesh2DSelection',
    toolName: 'get_mesh2d_selection',
    description: 'Read current Mesh2D component IDs, a logical Edge Ring/Loop or Face strip, or resolve components to unique vertex and boundary edge IDs. Optional Soft Selection returns positive weights in mesh-local pixels. Does not change the live selection.',
    parameters: { type: 'object', properties: { layerId: id, query: { description: 'List, find a range, or resolve an exact selection.', anyOf: [
      { type: 'object', additionalProperties: false, required: ['kind', 'mode'],
        properties: { kind: { enum: ['all'], description: 'List all stable component IDs.' },
          mode: { enum: [...modes], description: 'Component type to list.' } } },
      { type: 'object', additionalProperties: false, required: ['kind', 'mode', 'fromId', 'toId'],
        properties: { kind: { enum: ['range'], description: 'Find a unique chain between endpoints.' },
          mode: { enum: ['edge', 'face'], description: 'Use logical edges or a quad face strip.' }, fromId: id, toId: id,
          path: { enum: ['auto', 'ring', 'loop'], description: 'Edge traversal. Face ranges always follow the quad strip.' } } },
      { type: 'object', additionalProperties: false, required: ['kind', 'mode', 'ids'],
        properties: { kind: { enum: ['resolve'], description: 'Resolve IDs to shared vertices or boundary edges.' },
          mode: { enum: [...modes], description: 'Component type of the supplied IDs.' }, ids, softSelection: meshSoftSelectionSchema } },
    ] } }, required: ['layerId', 'query'] },
    read: ({ layerId, query }: { layerId: string; query: SelectionQuery }, scene) => {
      const layer = scene.layers.find(layer => layer.id === layerId)
      if (!layer) throw new Error('Mesh2D layer not found.')
      const model = localMeshSelection(layer)
      const topologyHash = layer.mesh2d!.geometry.topology.topologyHash
      if (query.kind === 'range') return JSON.stringify({
        topologyHash, ...model.range(query.mode, query.fromId, query.toId, query.path ?? 'auto'),
      })
      const mode: MeshComponentMode = query.mode === 'vertex' ? 'point' : query.mode
      if (query.kind === 'all') return JSON.stringify({
        topologyHash, ids: model.allIds(mode), ...(mode === 'border' ? { borders: model.boundaries() } : {}),
      })
      const current = new Set(model.allIds(mode))
      if (query.ids.some(id => !current.has(id))) throw new Error('A selected mesh component no longer exists.')
      const vertexIds = model.vertices(mode, query.ids)
      const weights = query.softSelection && authoredMeshSoftWeights(layer, vertexIds, query.softSelection)
      return JSON.stringify({ topologyHash, vertexIds, edgeIds: model.selectedEdges(mode, query.ids),
        ...(query.softSelection && { weights: weights ? Array.from(weights) : vertexIds.map(id => [id, 1]) }) })
    },
  })
}
