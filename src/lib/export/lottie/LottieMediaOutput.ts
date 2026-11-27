import { requireFrameBytes } from '../../asset/metadata'
import type { Asset } from '../../asset/types'
import { measureJson } from '../../format/json'
import { exportEditableLottie, type LottieExportImage, type LottieExportOptions } from '../../format/lottie/LottieExporter'
import type { LottieRecord } from '../../format/lottie/LottieProperties'
import { lottieRaster, LOTTIE_IMAGE_BYTES, LOTTIE_IMAGES_BYTES } from '../../format/lottie/LottieRaster'
import { sceneSourceData } from '../../format/scene/sceneSourceData'
import { BoundedBinaryReader } from '../../resources/io'
import type { ChronoScene } from '../../types'
import type { OutputScope } from '../resources'

interface SourceImage extends LottieExportImage {
  readonly asset: Asset
}

/** A single borrowed image and its stable Lottie reference. The destination
 * writer copies bytes inside the callback if it needs them after settlement. */
interface ImageEntry {
  readonly refId: string
  readonly bytes: Uint8Array<ArrayBuffer>
  readonly info: ReturnType<typeof lottieRaster>
}

/** Convert selected artwork, then read only its deduplicated raster sources.
 * The destination owns record encoding and completion, and the caller holds
 * the scene asset lease throughout. A failed source names the affected asset. */
export async function lottieWithMedia(scene: ChronoScene, options: LottieExportOptions, scope: OutputScope,
  signal: AbortSignal, write: (image: ImageEntry) => LottieRecord | Promise<LottieRecord>,
  limits: { jsonBytes: number; imageBytes?: number; allowWebp?: boolean }): Promise<LottieRecord> {
  const measured = measureJson(sceneSourceData({ ...scene, assets: [] }), { maxBytes: limits.jsonBytes })
  const sources = new Map<string, SourceImage>()
  const assets = new Map(scene.assets.map(asset => [asset.id, asset]))
  const document = scope.own(Math.max(1, measured.nodes * 256), () =>
    exportEditableLottie(scene, options, assetId => {
      const existing = sources.get(assetId)
      if (existing) return existing
      const asset = assets.get(assetId), width = asset?.width, height = asset?.height
      if (asset?.type !== 'image' || !width || !height) throw new Error('Missing image source or source dimensions.')
      requireFrameBytes(width, height, undefined, 'Lottie image')
      const source = { refId: `image-${sources.size + 1}`, width, height, asset }
      sources.set(assetId, source)
      return source
    })).value
  if (Array.isArray(document.layers) && document.layers.length > 1024)
    throw new RangeError('Export exceeds the editable package limit of 1,024 Lottie layers.')
  const reader = new BoundedBinaryReader({ maxBytes: LOTTIE_IMAGE_BYTES, budget: scope.budget })
  let remaining = limits.imageBytes ?? LOTTIE_IMAGES_BYTES
  const packaged: LottieRecord[] = []
  for (const { asset, refId, width, height } of Array.from(sources.values())) {
    scope.check(signal)
    try {
      const data = await reader.readResponse(await fetch(asset.url, { signal }), { signal })
      try {
        if (data.byteLength > remaining) throw new RangeError('Linked images exceed the package byte limit.')
        const bytes = new Uint8Array(data.buffer), info = lottieRaster(bytes)
        if (limits.allowWebp === false && info.extension === 'webp') throw new Error('After Effects bridge images must be PNG or JPEG.')
        if (info.width !== width || info.height !== height) throw new Error('Encoded image dimensions differ from the scene asset.')
        packaged.push(await write({ refId, bytes, info }))
        remaining -= data.byteLength
      } finally { data.release() }
    } catch (error) {
      scope.check(signal)
      throw new Error(`${asset.name}: ${error instanceof Error ? error.message : String(error)}`)
    }
  }
  document.assets = packaged
  return document
}
