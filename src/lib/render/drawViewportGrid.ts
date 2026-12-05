import { DEFAULT_VIEWPORT_GRID_COLOR, validGridColor, validGridSpacing } from '../snap/gridSettings'

/** Draw a zero-origin editor grid in the caller's document pixel space.
 * Composition and texture viewports share defaults. A valid sRGB hex color
 * overrides the grid hue at the same opacity; invalid colors use the default.
 * The caller chooses its overlay order and owns clearing the canvas. */
export function drawViewportGrid(ctx: CanvasRenderingContext2D, width: number, height: number, step: number, color?: string): void {
  if (!validGridSpacing(step)) return
  const columns = Math.floor(width / step), rows = Math.floor(height / step)
  ctx.save()
  try {
    ctx.strokeStyle = validGridColor(color) ? color : DEFAULT_VIEWPORT_GRID_COLOR
    ctx.globalAlpha *= 0.18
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
