import { skinBrushValue, smoothSkinInfluences, type SkinBrushMode } from '../../../animation/skin/skinInfluences'
import { distToSegmentSq } from '../../../geometry/segmentDistance'
import type { MeshSnapshot } from '../poly/meshSnapshot'
import { setNativeInfluence } from './nativeSkinBinding'
import type { NativeSkinSource, SkinInfluence } from './nativeSkinSource'

/** Detached viewport coordinates in CSS pixels. One record per logical source
 * vertex, regardless of how many render corners a UV seam produces. */
export interface SkinScreenVertex { readonly id: string; readonly x: number; readonly y: number }

export interface NativeWeightBrush {
  readonly mode: SkinBrushMode
  readonly radius: number
  readonly value: number
  /** Zero is a hard edge, larger exponents fall off faster. */
  readonly falloff: number
}

export const defaultNativeWeightBrush: NativeWeightBrush = { mode: 'add', radius: 48, value: .25, falloff: 1 }

/** Accumulate the same maximum-per-source-vertex falloff as the Mesh2D
 * brush. The swept segment avoids holes at low pointer event rates. */
export function collectSkinFalloffs(points: readonly SkinScreenVertex[], falloffs: Map<string, number>,
  start: { x: number; y: number }, end: { x: number; y: number }, brush: NativeWeightBrush): boolean {
  let changed = false
  for (const point of points) {
    const { dSq } = distToSegmentSq(point.x, point.y, start.x, start.y, end.x, end.y)
    if (dSq > brush.radius ** 2) continue
    const amount = brush.falloff ? (1 - Math.sqrt(dSq) / brush.radius) ** brush.falloff : 1
    if (amount <= (falloffs.get(point.id) ?? 0)) continue
    falloffs.set(point.id, amount)
    changed = true
  }
  return changed
}

/** Sample the whole gesture from its starting source. Smooth borrows mesh
 * neighbor connectivity, but always reads the unchanged starting weights.
 * Invalid lock, topology or influence budgets reject the edit atomically. */
export function paintNativeWeights(source: NativeSkinSource, mesh: MeshSnapshot, boneId: string,
  brush: NativeWeightBrush, falloffs: ReadonlyMap<string, number>): NativeSkinSource {
  if (!Number.isFinite(brush.value) || brush.value < 0 || brush.value > 1 || !source.bones.some(bone => bone.deform && bone.id === boneId))
    throw new Error('Choose a deform bone and a brush value from 0 to 1.')
  const locked = new Set(source.lockedBoneIds)
  if (locked.has(boneId)) throw new Error('Unlock the active Skin bone before painting.')
  const known = new Set(mesh.vertices.map(vertex => vertex.id))
  const adjacency = brush.mode === 'smooth' ? skinNeighbors(mesh) : undefined
  const weights: Record<string, readonly SkinInfluence[]> = { ...source.weights }
  let changed = false
  for (const [id, falloff] of Array.from(falloffs)) {
    if (!known.has(id) || !Number.isFinite(falloff) || falloff < 0 || falloff > 1) throw new Error('Invalid Skin brush selection.')
    if (!falloff) continue
    const before = source.weights[id] ?? []
    const active = before.find(entry => entry.boneId === boneId)?.weight ?? 0
    const lockedTotal = before.reduce((total, entry) => total + (locked.has(entry.boneId) ? entry.weight : 0), 0)
    const value = brush.mode === 'smooth' ? active : Math.min(Math.max(0, 1 - lockedTotal), skinBrushValue(brush.mode, active, brush.value, falloff))
    const after = brush.mode === 'smooth'
      ? smoothSkinInfluences(before, (adjacency?.get(id) ?? []).map(neighbor => source.weights[neighbor] ?? []), brush.value * falloff, locked)
      : value === active ? before : setNativeInfluence(before, source.bones, boneId, value, locked)
    if (after.length > 4) throw new Error('Smoothing would add a fifth influence. Reduce the brush region.')
    if (after.length === before.length && after.every(entry => before.some(prior => prior.boneId === entry.boneId && Math.abs(prior.weight - entry.weight) < 1e-12))) continue
    if (after.length) weights[id] = after
    else delete weights[id]
    changed = true
  }
  return changed ? { ...source, weights } : source
}

/** Primitive half-edge topology contributes one neighbor in each direction. */
function skinNeighbors(mesh: MeshSnapshot): Map<string, string[]> {
  const neighbors = new Map(mesh.vertices.map(vertex => [vertex.id, [] as string[]]))
  for (const { vertices: [a, b] } of mesh.edges) {
    neighbors.get(a)!.push(b)
    neighbors.get(b)!.push(a)
  }
  return neighbors
}
