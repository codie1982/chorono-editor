import type { RenderContext } from '../RenderContext'
import type { Layer } from '../../types'
import { dynamicMeshPixels, readDynamicMeshAsset, type DynamicMeshBinding } from '../../mesh2d/surfaceMask/dynamicMask'
import { surfaceMaskGeometryKey } from '../../mesh2d/surfaceMask/codec'
import { renderSurfacePool } from '../resources/CanvasSurfacePool'
import { drawCanonicalMeshTexture } from '../mesh2dRenderer'

/** One current material binding, independent of underlying Mesh2D appearance.
 * Later two-image stages replace earlier ones in stack order. */
function dynamicMaterial(layer: Layer): DynamicMeshBinding | undefined {
  return layer.mesh2d?.dynamicMasks?.findLast(binding => !!binding.textureAId && !!binding.textureBId)
}

/** Resolve explicit two-texture output in normalized UV. The grayscale blend
 * is coverage-weighted in the existing premultiplied Canvas2D color space.
 * Both scratch surfaces are leased only for the draw and returned on error. */
export function drawDynamicMeshMaterial(ctx: RenderContext, layer: Layer, positions: ArrayLike<number>): boolean {
  const binding = dynamicMaterial(layer), mesh = layer.mesh2d
  if (!binding || !mesh) return false
  try {
    const a = ctx.assets.get(binding.textureAId!), b = ctx.assets.get(binding.textureBId!)
    if (!a || !b) throw new Error('Dynamic Mesh textures are unavailable.')
    if (!binding.assetId) return drawCanonicalMeshTexture(ctx.canvas, mesh.geometry, positions, a)
    const clip = readDynamicMeshAsset(ctx.scene.assets.find(asset => asset.id === binding.assetId))
    if (surfaceMaskGeometryKey(mesh.geometry) !== clip.geometryKey) throw new Error('Dynamic Mesh UVs changed. Re-bake the contact map.')
    const size = clip.recipe.resolution, matte = renderSurfacePool.acquire(size, size)
    try {
      const base = renderSurfacePool.acquire(size, size)
      try {
        const effect = matte.context, output = base.context
        const image = effect.createImageData(size, size)
        image.data.set(dynamicMeshPixels(clip, ctx.timeMs))
        effect.putImageData(image, 0, 0)
        output.drawImage(a, 0, 0, size, size)
        output.globalCompositeOperation = 'destination-out'
        output.drawImage(matte.canvas, 0, 0)
        effect.globalCompositeOperation = 'source-in'
        effect.drawImage(b, 0, 0, size, size)
        output.globalCompositeOperation = 'lighter'
        output.drawImage(matte.canvas, 0, 0)
        if (!drawCanonicalMeshTexture(ctx.canvas, mesh.geometry, positions, base.canvas))
          throw new Error('Dynamic Mesh material requires invertible triangle UVs.')
        return true
      } finally { base.release() }
    } finally { matte.release() }
  } catch (error) {
    if (ctx.assets.finalOutput) throw error
    return false
  }
}
