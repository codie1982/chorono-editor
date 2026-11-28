import { validGridSpacing } from '../snap/gridSettings'

/** Draw a zero-origin editor grid in the caller's document pixel space.
 * Composition and texture viewports share spacing, color and line width.
 * The caller chooses its overlay order and owns clearing the canvas. */
export function drawViewportGrid(ctx: CanvasRenderingContext2D, width: number, height: number, step: number): void {
  if (!validGridSpacing(step)) return
  const columns = Math.floor(width / step), rows = Math.floor(height / step)
  ctx.save()
  try {
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.18)'
    ctx.lineWidth = 1
    ctx.beginPath()
    for (let i = 0; i <= columns; i++) {
      const x = i * step
      ctx.moveTo(x, 0); ctx.lineTo(x, height)
    }
    for (let i = 0; i <= rows; i++) {
      const y = i * step
      ctx.moveTo(0, y); ctx.lineTo(width, y)
    }
    ctx.stroke()
  } finally { ctx.restore() }
}
