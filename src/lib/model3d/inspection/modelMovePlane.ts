import type { ModelGizmo } from './types'

export const modelMovePlanes = { xy: ['x', 'y'], xz: ['x', 'z'], yz: ['y', 'z'] } as const
export type ModelMovePlane = keyof typeof modelMovePlanes

/** Convert two local axes to screen pixel directions. Edge-on planes and
 * collapsed axes cannot be inverted reliably, so omit their handles. */
export function projectModelMovePlane(gizmo: ModelGizmo, plane: ModelMovePlane) {
  const [a, b] = modelMovePlanes[plane]
  const first = { x: gizmo.axes[a].x - gizmo.origin.x, y: gizmo.axes[a].y - gizmo.origin.y }
  const second = { x: gizmo.axes[b].x - gizmo.origin.x, y: gizmo.axes[b].y - gizmo.origin.y }
  const det = first.x * second.y - first.y * second.x
  if (!gizmo.unitsPerHandle[a] || !gizmo.unitsPerHandle[b] || !Number.isFinite(det)
    || Math.abs(det) < .14 * Math.hypot(first.x, first.y) * Math.hypot(second.x, second.y)) return undefined
  return { first, second, det }
}

/** Invert a projected handle displacement into its two local-unit deltas.
 * The perpendicular axis is never part of the operation. */
export function modelMovePlaneDelta(gizmo: ModelGizmo, plane: ModelMovePlane, dx: number, dy: number): readonly [number, number] {
  const basis = projectModelMovePlane(gizmo, plane)
  if (!basis) return [0, 0]
  const [a, b] = modelMovePlanes[plane], { first, second, det } = basis
  return [
    (dx * second.y - dy * second.x) / det * gizmo.unitsPerHandle[a],
    (first.x * dy - first.y * dx) / det * gizmo.unitsPerHandle[b],
  ]
}
