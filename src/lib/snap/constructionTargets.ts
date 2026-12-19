import { selectionNeighbors } from '../geometry/layout/selectionNeighbors'
import { snapIncrement } from './snapIncrement'
import type { SnapRect, Vec2 } from './SnapCandidate'

export interface ConstructionTarget {
  axis: 'x' | 'y'
  kind: 'gap' | 'size' | 'symmetry'
  value: number
  sourceId: string
  distance: number
}

/** Additional bounds constraints in composition pixels. Translate the origin
 * for equal gap and mirror targets, adjust the extent for equal size. Sort
 * before finding cardinal neighbors to make equal distances order-independent.
 * Only the nearest 128 references enter the quadratic neighbor search. */
export function constructionTargets(moving: SnapRect, others: readonly (SnapRect & { id: string })[], center: Vec2,
  threshold: number): ConstructionTarget[] {
  const out: ConstructionTarget[] = []
  const distance = (p: Vec2) => Math.hypot(p.x - moving.x, p.y - moving.y)
  const candidates = [...others].sort((a, b) => distance(a) - distance(b) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)).slice(0, 128)
  const add = (axis: 'x' | 'y', kind: ConstructionTarget['kind'], value: number, sourceId: string) => {
    const distance = Math.abs((kind === 'size' ? moving[axis === 'x' ? 'width' : 'height'] : moving[axis]) - value)
    if (distance <= threshold) out.push({ axis, kind, value, sourceId, distance })
  }
  for (const target of candidates) for (const axis of ['x', 'y'] as const) {
    const size = axis === 'x' ? 'width' : 'height'
    add(axis, 'size', target[size], target.id)
    add(axis, 'symmetry', 2 * center[axis] - target[axis] - (moving[size] + target[size]) / 2, target.id)
  }
  for (const { before, after, gap, axis } of selectionNeighbors(candidates.map(bounds => ({ id: bounds.id, bounds })))) {
    const size = axis === 'x' ? 'width' : 'height', pair = before.id + ':' + after.id
    if (gap < 0) continue
    if (gap >= moving[size]) add(axis, 'gap', before.bounds[axis] + before.bounds[size] + (gap - moving[size]) / 2, pair)
    add(axis, 'gap', before.bounds[axis] - gap - moving[size], pair)
    add(axis, 'gap', after.bounds[axis] + after.bounds[size] + gap, pair)
  }
  return out.sort((a, b) => a.distance - b.distance || (a.sourceId < b.sourceId ? -1 : a.sourceId > b.sourceId ? 1 : 0))
}

/** Quantize a gesture in a rotated local basis around a stable world pivot.
 * Zero/invalid steps disable only their own family. Distance is in composition
 * pixels, positive angles clockwise. A zero vector has no direction. */
export function snapPolar(origin: Vec2, pointer: Vec2, distanceStep: number, angleStep: number, localDegrees = 0): Vec2 {
  const x = pointer.x - origin.x, y = pointer.y - origin.y
  const length = snapIncrement(Math.hypot(x, y), distanceStep)
  const degrees = snapIncrement(Math.atan2(y, x) * 180 / Math.PI - localDegrees, angleStep) + localDegrees
  const angle = degrees * Math.PI / 180
  return { x: origin.x + length * Math.cos(angle), y: origin.y + length * Math.sin(angle) }
}
