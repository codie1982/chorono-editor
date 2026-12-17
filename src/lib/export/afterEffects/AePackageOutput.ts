import { assetSourcePool } from '../../asset/sources'
import { AE_PACKAGE_BYTES, AE_PACKAGE_FORMAT, AE_PACKAGE_IMAGE_BYTES, validateAeComposition } from '../../format/afterEffects/AePackage'
import { utf8ByteLength } from '../../format/json'
import type { LottieExportOptions } from '../../format/lottie/LottieExporter'
import type { ResourceLease } from '../../resources/residency'
import type { ChronoScene } from '../../types'
import { lottieWithMedia } from '../lottie/LottieMediaOutput'
import { editorOutputResources, outputBase64, outputJson, type OutputResources, type OutputScope } from '../resources'
import type { TextDownloadResult } from '../text'

/** Download one editable timeline for the After Effects bridge. The project
 * remains unchanged. The result pin owns its JSON Blob until download settles. */
export function acquireAePackageDownload(scene: ChronoScene, options: LottieExportOptions = {},
  execution: { signal?: AbortSignal; resources?: OutputResources } = {}): Promise<ResourceLease<TextDownloadResult>> {
  return assetSourcePool.withAssets(scene.assets, () => (execution.resources ?? editorOutputResources).run(
    (scope, signal) => aePackageInScope(scene, options, scope, signal), execution))
}

/** Reuse the caller's asset pins and output budget. The returned JSON blob
 * is owned by that scope. Validation and cancellation publish no partial data. */
export async function aePackageInScope(scene: ChronoScene, options: LottieExportOptions,
  scope: OutputScope, signal: AbortSignal): Promise<TextDownloadResult> {
  const name = scene.composition.id || 'scene'
  if (name.length > 512) throw new RangeError('Output project name exceeds 512 characters.')
  const temporary = scope.child()
  try {
    const composition = await lottieWithMedia(scene, options, temporary, signal, ({ refId, bytes, info }) => {
      const encoded = outputBase64(temporary, bytes, AE_PACKAGE_IMAGE_BYTES, signal)
      try {
        const p = temporary.own((encoded.value.length + 32) * 2, () => `data:${info.mimeType};base64,${encoded.value}`).value
        return { id: refId, w: info.width, h: info.height, u: '', p, e: 1 }
      } finally { encoded.release() }
    }, { jsonBytes: AE_PACKAGE_BYTES, imageBytes: AE_PACKAGE_IMAGE_BYTES, allowWebp: false })
    validateAeComposition(composition)
    const text = outputJson(temporary, { format: AE_PACKAGE_FORMAT, version: 1, composition, warnings: [] },
      { maxBytes: AE_PACKAGE_BYTES, maxChars: AE_PACKAGE_BYTES }).value
    const blob = scope.own(Math.max(1, utf8ByteLength(text, AE_PACKAGE_BYTES)),
      () => new Blob([text], { type: 'application/json' })).value
    scope.check(signal)
    return { blob, filename: `${name}.chorono-ae.json`, warnings: [] }
  } finally { temporary.dispose() }
}
