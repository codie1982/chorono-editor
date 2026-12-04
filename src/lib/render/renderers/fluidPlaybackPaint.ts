import { FLUID_DEFAULT_COLOR } from '@/lib/simulation/fluid/PhysicsFluidAuthoring'
import type { Layer } from '@/lib/types'
import type { RenderContext } from '../RenderContext'
import { paintFluidSurface } from './fluidSurfacePaint'

/** Paint one held, solver-free Liquid sample. Position is captured in world
 * metres, converted once to px and placed in the output layer's local frame.
 * Editor/playback/final raster all use the same color and sample contract. */
export function renderFluidPlayback(ctx: RenderContext, layer: Layer): void {
  const binding = layer.fluidPlayback
  if (!binding || ctx.timeMs < binding.startTimeMs) return
  const clip = ctx.assets.fluidPlaybackForAsset?.(binding.assetId)
  if (!clip || clip.header.recipeHash !== binding.recipeHash || clip.header.generationId !== binding.generationId) {
    if (ctx.assets.finalOutput) throw new Error('The applied Liquid playback is unavailable or mismatched.')
    return
  }
  const frame = clip.frameAt(ctx.timeMs - binding.startTimeMs)
  const { positionsM } = frame
  if (!positionsM.length) return
  const { pixelsPerMeter, spacingM } = clip.header
  const radiusPx = spacingM * pixelsPerMeter * .42
  const { x, y } = binding.originPx
  const { canvas } = ctx
  const fill = layer.style?.fill
  canvas.save()
  try {
    canvas.fillStyle = (fill?.type === 'solid' ? fill.color : undefined) ?? FLUID_DEFAULT_COLOR
    if (fill?.opacity !== undefined) canvas.globalAlpha *= fill.opacity / 100
    if (layer.fluidSurface?.enabled) {
      try { paintFluidSurface(canvas, clip, frame, binding.originPx, layer.fluidSurface, !!ctx.assets.finalOutput) }
      catch (error) {
        if (ctx.assets.finalOutput) throw error
        if (ctx.renderMode === 'editor') drawSurfaceDiagnostic(canvas, error instanceof Error ? error.message : 'Metaball surface is unavailable.')
      }
      return
    }
    canvas.beginPath()
    for (let index = 0; index < positionsM.length; index += 2) {
      const px = positionsM[index] * pixelsPerMeter - x
      const py = positionsM[index + 1] * pixelsPerMeter - y
      canvas.moveTo(px + radiusPx, py)
      canvas.arc(px, py, radiusPx, 0, Math.PI * 2)
    }
    canvas.fill()
  } finally { canvas.restore() }
}

/** Editor diagnostics preserve a true empty surface for over-budget
 * requests. Prepared final output instead rejects with the same reason. */
function drawSurfaceDiagnostic(canvas: CanvasRenderingContext2D, text: string): void {
  canvas.fillStyle = '#fbbf24'
  canvas.font = '12px sans-serif'
  canvas.fillText(text, 0, 0)
}
