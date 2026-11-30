import type { ModelGizmo } from '../inspection/types'

type ScreenPoint = ModelGizmo['origin']

/** Convert projected unit endpoints into constant-length CSS handles and the inverse local-unit drag scale. */
export function projectModelGizmoAxes(origin: ScreenPoint, unitEnd: (axis: 'x' | 'y' | 'z') => ScreenPoint): Pick<ModelGizmo, 'origin' | 'axes' | 'unitsPerHandle'> {
  const axes = {} as ModelGizmo['axes'], unitsPerHandle = {} as ModelGizmo['unitsPerHandle']
  for (const axis of ['x', 'y', 'z'] as const) {
    const end = unitEnd(axis), dx = end.x - origin.x, dy = end.y - origin.y, length = Math.hypot(dx, dy)
    const factor = Number.isFinite(length) && length > .001 ? 65 / length : 0
    axes[axis] = factor ? { x: origin.x + dx * factor, y: origin.y + dy * factor } : origin
    unitsPerHandle[axis] = factor
  }
  return { origin, axes, unitsPerHandle }
}
