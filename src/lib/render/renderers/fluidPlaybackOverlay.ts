import { resolveLayerWorldMatrix } from '@/lib/geometry/resolveLayerWorldMatrix'
import type { Layer } from '@/lib/types'
import type { PhysicsRegionPx } from '@/lib/types/physics'
import type { RenderContext } from '../RenderContext'

/** Paint selected Liquid source bounds as editor guides in composition px.
 * Accepted playback remains in layer-local space and can move independently.
 * Undo the output layer's evaluated transform before drawing authored regions.
 * The operation borrows the canvas only and restores its transform and style. */
export function drawFluidPlaybackOverlay(ctx: RenderContext, layer: Layer): void {
  if (ctx.renderMode !== 'editor' || !ctx.isSelected(layer.id)) return
  const authored = ctx.sourceScene ?? ctx.scene
  const source = authored.physics?.world?.fluids?.find(item => item.layerId === layer.id)
  if (!source) return
  drawSimulationRegions(ctx, layer, source.boundsPx, source.emitterPx, source.drainPx)
}

/** Outline a selected Smoke domain and emitter in composition pixels. */
export function drawGasPlaybackOverlay(ctx: RenderContext, layer: Layer): void {
  if (ctx.renderMode !== 'editor' || !ctx.isSelected(layer.id)) return
  const authored = ctx.sourceScene ?? ctx.scene
  const source = authored.physics?.world?.gases?.find(item => item.layerId === layer.id)
  if (source) drawSimulationRegions(ctx, layer, source.domainPx, source.emitterPx)
}

/** Draw source guides independently from the accepted layer's evaluated
 * visual transform. Borrow and return the original Canvas state. */
function drawSimulationRegions(ctx: RenderContext, layer: Layer, domain: PhysicsRegionPx, emitter: PhysicsRegionPx, drain?: PhysicsRegionPx): void {
  const matrix = resolveLayerWorldMatrix(layer, ctx.scene, ctx.timeMs, ctx.overrides, ctx.layerIndex)
  if (Math.abs(matrix.determinant()) < 1e-9) return
  const { canvas } = ctx
  canvas.save()
  try {
    matrix.invert().applyToCanvas(canvas)
    const basis = canvas.getTransform()
    const displayScale = Math.max(.01, (Math.hypot(basis.a, basis.b) + Math.hypot(basis.c, basis.d)) / 2)
    canvas.globalAlpha = 1
    canvas.globalCompositeOperation = 'source-over'
    canvas.filter = 'none'
    canvas.lineWidth = 1.4 / displayScale
    strokeRegion(canvas, domain, '#475569', [])
    strokeRegion(canvas, emitter, '#0284c7', [6 / displayScale, 3 / displayScale])
    if (drain) strokeRegion(canvas, drain, '#b45309', [2 / displayScale, 4 / displayScale])
  } finally { canvas.restore() }
}

/** Draw one bounded authoring region with a distinct editor line pattern. */
function strokeRegion(canvas: CanvasRenderingContext2D, rect: PhysicsRegionPx, color: string, dash: number[]): void {
  canvas.strokeStyle = color
  canvas.setLineDash(dash)
  canvas.strokeRect(rect.x, rect.y, rect.width, rect.height)
}
