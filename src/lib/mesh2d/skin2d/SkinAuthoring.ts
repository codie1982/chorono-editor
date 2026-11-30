import type { Layer } from '../../types'
import { Matrix2D } from '../../geometry/Matrix2D'
import { Mesh2DAdjacencyBuilder } from '../../geometry/mesh2d/Mesh2DAdjacencyBuilder'
import { assertMeshSkin2D, assertSkinUnit, setSkinWeight, smoothSkinVertex } from './SkinWeights'
import type { MeshSkin2D, MeshSkinVertex2D } from './types'
import { meshModifierRestIdentity } from '../../modifiers'
import { distToSegmentSq } from '../../geometry/segmentDistance'

/** Immutable binding update. Keeps geometry, UV, topology and unrelated fields.
 * Every caller uses the native layer command for one atomic Undo transaction. */
export function withMeshSkin(layer: Layer, skin: MeshSkin2D | undefined): Layer {
  if (layer.type !== 'mesh2d' || !layer.mesh2d) throw new Error('Select a Mesh2D layer.')
  if (skin) assertMeshSkin2D(skin)
  return { ...layer, mesh2d: { ...layer.mesh2d, skin } }
}

/** Return an admitted current binding, refusing writes to stale vertex IDs. */
export function requireCurrentSkin(layer: Layer): MeshSkin2D {
  const skin = layer.mesh2d?.skin
  if (!skin || !layer.mesh2d) throw new Error('Bind skin before editing weights.')
  assertMeshSkin2D(skin)
  if (skin.topologyHash !== layer.mesh2d.geometry.topology.topologyHash
    || skin.restIdentity !== meshModifierRestIdentity(layer.mesh2d.geometry)
    || skin.vertices.length !== layer.mesh2d.geometry.topology.vertexIds.length
    || skin.vertices.some((v, i) => v.vertexId !== layer.mesh2d!.geometry.topology.vertexIds[i])) throw new Error('Skin topology changed. Rebind before editing weights.')
  return skin
}

/** Explicit complete records for selected vertices. Relative weights must total
 * one (or be empty); locked bone weights cannot change. No automatic pruning. */
export function replaceSkinVertices(layer: Layer, vertices: readonly MeshSkinVertex2D[]): Layer {
  const skin = requireCurrentSkin(layer), updates = new Map(vertices.map(v => [v.vertexId, v]))
  if (updates.size !== vertices.length) throw new Error('Duplicate skin vertex update.')
  const known = new Map(skin.vertices.map(v => [v.vertexId, v]))
  for (const vertex of vertices) {
    const previous = known.get(vertex.vertexId)
    if (!previous) throw new Error('Unknown skin vertex.')
    for (const id of skin.lockedBoneIds) if ((previous.influences.find(w => w.boneId === id)?.weight ?? 0)
      !== (vertex.influences.find(w => w.boneId === id)?.weight ?? 0)) throw new Error('Unlock the skin bone before changing its weight.')
  }
  return withMeshSkin(layer, { ...skin, vertices: skin.vertices.map(v => updates.get(v.vertexId) ?? v) })
}

/** Generate a deterministic starting distribution from bind-space segment
 * distance. Nearest four bones receive regularized inverse-square weights;
 * a 20%-segment-length radius keeps joint transitions editable and continuous.
 * This is geometric initialization,
 * not an anatomical solver. Existing locked weights require explicit unlock. */
export function autoWeightSkin(layer: Layer): Layer {
  const skin = requireCurrentSkin(layer), mesh = layer.mesh2d!
  if (skin.lockedBoneIds.length) throw new Error('Unlock skin bones before automatic weighting.')
  const segments = skin.bones.map(bone => {
    const m = new Matrix2D(...bone.inverseBind).invert()
    return { id: bone.layerId, a: m.applyToPoint(bone.origin), b: m.applyToPoint(bone.tip) }
  })
  const radius = Math.max(1, ...segments.map(segment => Math.hypot(segment.b.x - segment.a.x, segment.b.y - segment.a.y) * .2))
  const vertices = skin.vertices.map((vertex, i) => {
    const point = { x: mesh.geometry.positions[i * 2], y: mesh.geometry.positions[i * 2 + 1] }
    const distances = segments.map(segment => {
      return { id: segment.id, distance: Math.sqrt(distToSegmentSq(point.x, point.y, segment.a.x, segment.a.y, segment.b.x, segment.b.y).dSq) }
    }).sort((a, b) => a.distance - b.distance).slice(0, 4)
    const chosen = distances
    const scores = chosen.map(item => 1 / (radius * radius + item.distance * item.distance))
    const sum = scores.reduce((a, b) => a + b, 0)
    return { ...vertex, influences: chosen.map((item, j) => ({ boneId: item.id, weight: scores[j] / sum })) }
  })
  return withMeshSkin(layer, { ...skin, vertices })
}

export interface SkinPaintOptions {
  readonly boneId: string
  readonly vertexIds: readonly string[]
  readonly mode: 'replace' | 'add' | 'subtract' | 'smooth'
  readonly value: number
  /** Optional per-vertex brush falloff, in selection order. */
  readonly falloffs?: readonly number[]
}

/** Paint a selected region from one immutable snapshot (Jacobi smoothing).
 * Normalizes unlocked neighbors while preserving locks. Brush hits/falloff are
 * supplied in source-ID order by the viewport; numeric edits reuse this path. */
export function paintSkinWeights(layer: Layer, options: SkinPaintOptions): Layer {
  const skin = requireCurrentSkin(layer)
  assertSkinUnit(options.value)
  if (!skin.bones.some(b => b.layerId === options.boneId)) throw new Error('Select a bound skin bone.')
  const selected = new Map(options.vertexIds.map((id, i) => [id, options.falloffs?.[i] ?? 1]))
  if (selected.size !== options.vertexIds.length || options.falloffs && options.falloffs.length !== options.vertexIds.length) throw new Error('Invalid paint selection.')
  selected.forEach(assertSkinUnit)
  const knownIds = new Set(skin.vertices.map(v => v.vertexId))
  if (options.vertexIds.some(id => !knownIds.has(id))) throw new Error('Unknown paint vertex.')
  const adjacency = options.mode === 'smooth' ? new Mesh2DAdjacencyBuilder().build(layer.mesh2d!.geometry.topology) : undefined
  const weight = (v: MeshSkinVertex2D) => v.influences.find(w => w.boneId === options.boneId)?.weight ?? 0
  const locked = new Set(skin.lockedBoneIds)
  if (locked.has(options.boneId)) throw new Error('Unlock the selected skin bone before editing.')
  const vertices = skin.vertices.map((vertex, i) => {
    const falloff = selected.get(vertex.vertexId)
    if (falloff === undefined) return vertex
    const before = weight(vertex), strength = options.value * falloff
    if (options.mode === 'smooth') return smoothSkinVertex(vertex, (adjacency?.vertexNeighbors[i] ?? []).map(index => skin.vertices[index]), strength, locked)
    const next = options.mode === 'replace' ? before + (options.value - before) * falloff
      : before + (options.mode === 'add' ? strength : -strength)
    return setSkinWeight(vertex, options.boneId, Math.max(0, Math.min(1, next)), locked)
  })
  return withMeshSkin(layer, { ...skin, vertices })
}
