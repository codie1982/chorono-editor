import { assetSourcePool } from '../../asset/sources'
import { DOT_LOTTIE_ARCHIVE_BYTES, DOT_LOTTIE_JSON_BYTES } from '../../format/dotlottie/DotLottieManifest'
import { utf8ByteLength } from '../../format/json'
import type { LottieExportOptions } from '../../format/lottie/LottieExporter'
import type { ResourceLease } from '../../resources/residency'
import type { ChronoScene } from '../../types'
import { lottieWithMedia } from '../lottie/LottieMediaOutput'
import { editorOutputResources, outputJson, type OutputResources, type OutputScope } from '../resources'
import { ZipWriter } from '../sequence/ZipWriter'
import type { TextDownloadResult } from '../text'

/** Prepare one selected timeline (optionally its work area) as a dotLottie
 * v2 download. Pins source assets through fetch/compress settlement; the
 * caller owns the finished result lease. Errors publish no partial archive. */
export function acquireDotLottieDownload(scene: ChronoScene, options: LottieExportOptions = {},
  execution: { signal?: AbortSignal; resources?: OutputResources } = {}): Promise<ResourceLease<TextDownloadResult>> {
  return assetSourcePool.withAssets(scene.assets, () => (execution.resources ?? editorOutputResources)
    .run((scope, signal) => dotLottieInScope(scene, options, scope, signal), execution))
}

/** Run inside the existing output budget and preserve only referenced rasters,
 * deduplicated by native asset id. Image placement stays in Lottie geometry. */
export async function dotLottieInScope(scene: ChronoScene, options: LottieExportOptions, scope: OutputScope,
  signal: AbortSignal): Promise<TextDownloadResult> {
  scope.check(signal)
  const name = scene.composition.id || 'scene'
  if (name.length > 512) throw new RangeError('Output project name exceeds 512 characters.')
  const temporary = scope.child()
  const zip = new ZipWriter({ scope: temporary, compression: 'deflate', mimeType: 'application/zip+dotlottie',
    maxBytes: DOT_LOTTIE_ARCHIVE_BYTES, maxEntries: 1026 })
  try {
    const document = await lottieWithMedia(scene, options, temporary, signal, async ({ refId, bytes, info }) => {
      const filename = `${refId}.${info.extension}`
      const blob = temporary.own(bytes.byteLength, () => new Blob([bytes], { type: info.mimeType }))
      try { await zip.addBlob(`i/${filename}`, blob.value, signal) }
      finally { blob.release() }
      return { id: refId, w: info.width, h: info.height, u: 'i/', p: filename, e: 0 }
    }, { jsonBytes: DOT_LOTTIE_JSON_BYTES })
    const id = String(document.nm || 'animation').replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 128) || 'animation'
    await addJson(zip, temporary, 'manifest.json', { version: '2', generator: 'Chorono Editor',
      animations: [{ id }], initial: { animation: id } }, signal)
    await addJson(zip, temporary, `a/${id}.json`, document, signal)
    scope.check(signal)
    const blob = scope.adopt(zip.finishOwned()).value
    return { blob, filename: `${name}.lottie`, warnings: [] }
  } finally { zip.dispose(); temporary.dispose() }
}

/** Serialize and deflate one UTF-8 JSON entry under the same job allowance. */
async function addJson(zip: ZipWriter, scope: OutputScope, path: string, value: unknown, signal: AbortSignal) {
  const temporary = scope.child()
  try {
    const text = outputJson(temporary, value, { maxBytes: DOT_LOTTIE_JSON_BYTES, maxChars: DOT_LOTTIE_JSON_BYTES }).value
    const blob = temporary.own(Math.max(1, utf8ByteLength(text, DOT_LOTTIE_JSON_BYTES)),
      () => new Blob([text], { type: 'application/json' })).value
    await zip.addBlob(path, blob, signal)
  } finally { temporary.dispose() }
}
