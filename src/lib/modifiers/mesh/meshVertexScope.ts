import type { Mesh2DGeometry } from '../../types/mesh2d'

type VertexScope = { readonly topologyHash: string; readonly vertexIds: readonly string[] }

/** Optional v1 target captured against the stage input. Missing means the
 * legacy whole-mesh behavior. An empty or malformed scope never widens it. */
export function vertexScope(value: unknown): VertexScope | undefined {
  if (value === undefined) return undefined
  if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid mesh selection scope.')
  const { topologyHash, vertexIds } = value as Record<string, unknown>
  if (typeof topologyHash !== 'string' || !topologyHash || !Array.isArray(vertexIds) || !vertexIds.length ||
    vertexIds.some(id => typeof id !== 'string' || !id) || new Set(vertexIds).size !== vertexIds.length)
    throw new Error('Invalid mesh selection scope.')
  return { topologyHash, vertexIds }
}

/** Resolve a stored stage-local subset or reject stale IDs before evaluation. */
export function meshVertexIndices(input: Mesh2DGeometry, value: unknown, label: string) {
  const scope = vertexScope(value)
  if (!scope) return undefined
  if (scope.topologyHash !== input.topology.topologyHash) throw new Error(label + ' selection no longer matches the mesh topology.')
  const wanted = new Set(scope.vertexIds), indices = new Set<number>()
  input.topology.vertexIds.forEach((id,index) => { if (wanted.has(id)) indices.add(index) })
  if (indices.size !== wanted.size) throw new Error('A selected ' + label + ' vertex no longer exists.')
  return indices
}
