import type { RenderContext } from '../RenderContext'
import type { Layer } from '../../types'
import { drawCanonicalMeshTexture } from '../mesh2dRenderer'
import { renderSurfacePool } from '../resources/CanvasSurfacePool'
import { readSurfaceMaskAsset, surfaceMaskGeometryKey } from '../../mesh2d/surfaceMask/codec'
import { SurfaceMaskRaster } from '../../mesh2d/surfaceMask/raster'
import type { SurfaceMaskClip } from '../../mesh2d/surfaceMask/types'

const samplers = new Map<SurfaceMaskClip, SurfaceMaskRaster>()

/** Borrow a small shared playback working set. Frames and checkpoints are
 * recreatable and never retain a Canvas/GPU handle. */
export function surfaceMaskPixels(clip: SurfaceMaskClip, timeMs: number) {
  const raster = samplers.get(clip) ?? new SurfaceMaskRaster(clip)
  samplers.delete(clip); samplers.set(clip, raster)
  if (samplers.size > 2) samplers.delete(samplers.keys().next().value!)
  return raster.sample(timeMs)
}

/** Draw a receiver-owned UV matte on the already isolated mesh surface.
 * Source-atop preserves the base alpha. The mask samples canonical UVs even
 * when base texture placement is cropped, flipped or animated. */
export function compositeMeshSurfaceMask(ctx: RenderContext, layer: Layer, positions: ArrayLike<number>): void {
  const binding = layer.surfaceMask2d, mesh = layer.mesh2d
  if (!binding?.enabled || !mesh) return
  try {
    const clip = readSurfaceMaskAsset(ctx.scene.assets.find(a => a.id === binding.assetId))
    if (surfaceMaskGeometryKey(mesh.geometry) !== clip.geometryKey) throw new Error('Surface mask UVs changed. Re-bake the mask.')
    if (ctx.timeMs < clip.recipe.startMs || (clip.recipe.rule === 'follow' && ctx.timeMs > clip.recipe.endMs)) return
    const size = clip.recipe.resolution, matte = renderSurfacePool.acquire(size, size)
    try {
      const mask = matte.context, pixels = mask.createImageData(size, size)
      pixels.data.set(surfaceMaskPixels(clip, ctx.timeMs))
      mask.putImageData(pixels, 0, 0)
      mask.globalCompositeOperation = 'source-in'
      const texture = binding.look.textureAssetId ? ctx.assets.get(binding.look.textureAssetId) : undefined
      if (binding.look.textureAssetId && !texture && ctx.assets.finalOutput) throw new Error('Surface mask effect texture is unavailable.')
      if (texture) mask.drawImage(texture, 0, 0, size, size)
      else { mask.fillStyle = binding.look.color; mask.fillRect(0, 0, size, size) }
      ctx.canvas.save()
      try {
        ctx.canvas.globalCompositeOperation = 'source-atop'
        ctx.canvas.globalAlpha = 1
        ctx.canvas.filter = 'none'
        drawCanonicalMeshTexture(ctx.canvas, mesh.geometry, positions, matte.canvas)
      } finally { ctx.canvas.restore() }
    } finally { matte.release() }
  } catch (error) {
    if (ctx.assets.finalOutput) throw error
  }
}
