import { buildShapePath } from '@/lib/render/shapeRenderer'
import type { GameShape2D } from '../types'

/** Draw validated Game artwork centered at the Actor's local origin in design
 * units. Callers provide the pose and camera transform. The existing Polygon
 * path has a point at each vertical extreme and horizontal span √3/2 of its
 * diameter. Normalize to the authored bounds so the placement box fits it.
 * A horizontal Line uses a butt cap so its stroke fits the same box contract.
 * Restores Canvas drawing state and replaces the current path. */
export function drawGameShape2D(context: CanvasRenderingContext2D, shape: GameShape2D): void {
  const { width, height, kind, color } = shape
  context.save()
  if (kind === 'line') {
    context.translate(-width / 2, 0)
    buildShapePath(context, 'line', width, height, 0)
    context.strokeStyle = color
    context.lineWidth = height
    context.lineCap = 'butt'
    context.setLineDash([])
    context.stroke()
  } else {
    const polygon = kind === 'polygon'
    const pathWidth = polygon ? height : width
    if (polygon) context.scale((2 * width) / (Math.sqrt(3) * height), 1)
    context.translate(-pathWidth / 2, -height / 2)
    buildShapePath(context, kind === 'rectangle' ? 'rect' : kind, pathWidth, height, 0)
    context.fillStyle = color
    context.fill()
  }
  context.restore()
}
