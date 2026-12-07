import type { DockEdge } from '@/components/dock/types'

export type ViewportToolbarDockEdge = Exclude<DockEdge, 'center'>

export const viewportToolbarEdges = ['left', 'right', 'top', 'bottom'] as const
export const viewportToolbarEdgeKeys: Partial<Record<string, ViewportToolbarDockEdge>> = {
  ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'top', ArrowDown: 'bottom',
}

/** Resolve the nearest edge in CSS pixels after the grip crosses its drag
 * threshold. A click or a release outside the work area has no destination. */
export function viewportToolbarDockEdge(
  bounds: Pick<DOMRect, 'left' | 'right' | 'top' | 'bottom'>,
  start: { x: number; y: number }, point: { x: number; y: number },
): ViewportToolbarDockEdge | null {
  const { x, y } = point
  if (Math.hypot(x - start.x, y - start.y) < 6 ||
    x < bounds.left || x > bounds.right || y < bounds.top || y > bounds.bottom) return null
  const distances = { left: x - bounds.left, right: bounds.right - x, top: y - bounds.top, bottom: bounds.bottom - y }
  return viewportToolbarEdges.reduce((nearest, side) => distances[side] < distances[nearest] ? side : nearest)
}
