import type { Mesh2DGeometry } from '../../../types/mesh2d'
import type { MeshTopologyEdit } from './topologyEdit'

interface VertexWeld {
  readonly keep: number
  readonly members: readonly number[]
}

/** Resolve welds in source-local pixels. Nearby connected selections form
 * transitive groups. Target Weld keeps the explicitly picked second vertex.
 * The comparison budget bounds previews even on very dense grids. */
export function meshVertexWelds(input: Mesh2DGeometry, edit: MeshTopologyEdit): readonly VertexWeld[] {
  const byId = new Map(input.topology.vertexIds.map((id, index) => [id, index]))
  const vertices = Array.from(new Set(edit.ids), id => byId.get(id))
  if (vertices.some(index => index === undefined)) throw new Error('A selected vertex no longer exists.')
  const selected = vertices as number[]
  if (edit.kind === 'collapseVertices') return [{ keep: Math.min(...selected), members: selected }]
  if (edit.kind === 'targetWeld') {
    if (selected.length !== 2) throw new Error('Pick a moving vertex, then a distinct target vertex.')
    return [{ keep: selected[1], members: selected }]
  }
  const tolerance = edit.tolerance
  if (tolerance === undefined || !Number.isFinite(tolerance) || tolerance < 0 || tolerance > 1e6)
    throw new Error('Enter a Weld distance from 0 to 1,000,000 local pixels.')
  if (selected.length < 2 || selected.length > 2048)
    throw new Error('Select 2 to 2,048 vertices to Weld.')
  selected.sort((a, b) => a - b)
  const parent = selected.map((_, index) => index)
  const root = (index: number): number => {
    while (index !== parent[index]) {
      parent[index] = parent[parent[index]]
      index = parent[index]
    }
    return index
  }
  for (let a = 0; a < selected.length; a++) {
    const first = selected[a] * 2
    for (let b = a + 1; b < selected.length; b++) {
      const second = selected[b] * 2
      const dx = input.positions[first] - input.positions[second], dy = input.positions[first + 1] - input.positions[second + 1]
      if (dx * dx + dy * dy <= tolerance * tolerance) {
        const left = root(a), right = root(b)
        parent[Math.max(left, right)] = Math.min(left, right)
      }
    }
  }
  const groups = new Map<number, number[]>()
  selected.forEach((index, order) => {
    const owner = root(order)
    const group = groups.get(owner)
    if (group) group.push(index)
    else groups.set(owner, [index])
  })
  const welds = Array.from(groups.values()).filter(group => group.length > 1).map(members => ({ keep: members[0], members }))
  if (!welds.length) throw new Error('No selected vertices are within the Weld distance.')
  return welds
}
