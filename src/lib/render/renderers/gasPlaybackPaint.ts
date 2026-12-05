import { parseAnimatableColor, type ColorValue } from '@/lib/color/ColorValue'
import { linearToSrgb, srgbToLinear } from '@/lib/color/srgb'
import { ResidentResourceCache } from '@/lib/resources/residency'
import { editorResourceBudget } from '@/lib/resources/budget'
import { flameOpticalAlpha, smokeOpticalAlpha } from '@/lib/simulation/gas/GasOptics'
import { DEFAULT_FLAME_LOOK, DEFAULT_GAS_LOOK, GAS_DEFAULT_COLOR } from '@/lib/simulation/gas/PhysicsGasAuthoring'
import type { GasPlaybackClip, GasPlaybackFrame } from '@/lib/simulation/gas/GasPlaybackClip'
import type { Layer } from '@/lib/types'
import type { RenderContext } from '../RenderContext'
import { renderSurfacePool } from '../resources/CanvasSurfacePool'

const decodedIds = new WeakMap<GasPlaybackClip, number>()
let nextId = 0
const pixels = new ResidentResourceCache<ImageData>({
  category: 'derived', label: 'Smoke optical raster', maxBytes: 2 * 1024 ** 2, maxEntries: 48,
  budget: editorResourceBudget, dispose: () => undefined,
})

/** Draw a held cell-centred smoke field through the exact same optical
 * compositor in editor playback and prepared final raster. The only native
 * surface is borrowed from the shared Canvas pool and released before return. */
export function renderGasPlayback(ctx: RenderContext, layer: Layer): void {
  const binding = layer.gasPlayback
  if (!binding || ctx.timeMs < binding.startTimeMs) return
  const clip = ctx.assets.gasPlaybackForAsset?.(binding.assetId)
  if (!clip || clip.header.recipeHash !== binding.recipeHash || clip.header.generationId !== binding.generationId
    || clip.header.solverVersion !== (binding.solverVersion ?? 1)) {
    if (ctx.assets.finalOutput) throw new Error('The applied Smoke playback is unavailable or mismatched.')
    return
  }
  if (!layer.size || layer.size.width <= 0 || layer.size.height <= 0) return
  const frame = clip.frameAt(ctx.timeMs - binding.startTimeMs)
  const { columns, rows } = clip.header
  const surface = renderSurfacePool.acquire(columns, rows)
  try {
    const raster = rasterForFrame(surface.context, clip, frame, layer)
    try { surface.context.putImageData(raster.value, 0, 0) } finally { raster.release() }
    ctx.canvas.save()
    try {
      ctx.canvas.imageSmoothingEnabled = true
      ctx.canvas.drawImage(surface.canvas, 0, 0, layer.size.width, layer.size.height)
    } finally { ctx.canvas.restore() }
  } finally { surface.release() }
}

/** Retain only the small optical buffers for exact sample/material keys. No
 * cache record owns a source clip, Canvas or simulation job. */
function rasterForFrame(context: CanvasRenderingContext2D, clip: GasPlaybackClip, frame: GasPlaybackFrame, layer: Layer) {
  let id = decodedIds.get(clip)
  if (id === undefined) { id = ++nextId; decodedIds.set(clip, id) }
  const { columns, rows } = clip.header
  const fill = layer.style?.fill
  const tint = parseAnimatableColor(fill?.color) ?? parseAnimatableColor(GAS_DEFAULT_COLOR)!
  const opacityScale = (fill?.type === 'none' ? 0 : fill?.opacity ?? 100) / 100
  const { extinctionM2Kg, depthM, flame = DEFAULT_FLAME_LOOK } = layer.gasLook ?? DEFAULT_GAS_LOOK
  const flameTint = frame.emission && flame.gain > 0 ? parseAnimatableColor(flame.color) : null
  const key = JSON.stringify([id, frame.timeMs, tint, opacityScale, extinctionM2Kg, depthM, flameTint, flame.gain])
  const cached = pixels.acquire(key)
  if (cached) return cached
  const bytes = columns * rows * 4
  const ticket = pixels.reserve(bytes)
  try {
    const raster = context.createImageData(columns, rows)
    const smokeLinear = toLinearTint(tint)
    const flameLinear = flameTint ? toLinearTint(flameTint) : undefined
    for (let index = 0; index < frame.smoke.length; index++) {
      const offset = 4 * index
      const density = frame.smoke[index]
      const absorption = smokeOpticalAlpha(density, extinctionM2Kg, depthM)
      const emission = frame.emission?.[index] ?? 0
      if (flameTint && flameLinear && emission > 0) {
        const fireAlpha = flameTint.a / 255 * flameOpticalAlpha(emission, density, extinctionM2Kg, depthM, flame.gain)
        const remainingSmoke = tint.a / 255 * absorption * (1 - fireAlpha), alpha = fireAlpha + remainingSmoke
        if (alpha <= 0) continue
        for (let channel = 0; channel < 3; channel++) {
          const linear = (flameLinear[channel] * fireAlpha + smokeLinear[channel] * remainingSmoke) / alpha
          raster.data[offset + channel] = 255 * linearToSrgb(linear)
        }
        raster.data[offset + 3] = 255 * alpha * opacityScale
      } else {
        raster.data[offset] = tint.r
        raster.data[offset + 1] = tint.g
        raster.data[offset + 2] = tint.b
        raster.data[offset + 3] = opacityScale * tint.a * absorption
      }
    }
    return pixels.admit(key, raster, bytes, ticket)
  } finally { if (ticket.state === 'reserved') ticket.release() }
}

/** Convert each material once, keeping display interpolation linear-light
 * until the existing Canvas ImageData color encoding boundary. */
function toLinearTint(color: ColorValue): readonly [number, number, number] {
  return [srgbToLinear(color.r / 255), srgbToLinear(color.g / 255), srgbToLinear(color.b / 255)]
}
