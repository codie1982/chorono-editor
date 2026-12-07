import type { BakePreparationContext } from '../bake/BakeContracts'
import {
  fractureGeometrySourceFingerprint, fractureGeometrySourceInput, type FractureGeometrySettings,
} from '@/lib/fracture/FractureGeometryAuthoring'
import { prepareFractureGeometryCandidate } from '@/lib/fracture/FractureGeometryWorkerClient'
import type { ChronoScene } from '@/lib/types'
import { withFractureMaskImage } from './readFractureMaskImage'

/** Capture the committed geometry inputs once for an editor-owned job. Mask
 * decoding is deferred to preparation with the exact asset revision and
 * job signal. The consuming worker never receives a live asset or canvas. */
export function captureDestructionPreviewRequest(scene: ChronoScene, settings: FractureGeometrySettings) {
  const fingerprint = fractureGeometrySourceFingerprint(scene, settings)
  const source = fractureGeometrySourceInput(scene, settings)
  const mask = settings.maskMap
  const asset = mask && scene.assets.find(item => item.id === mask.assetId && item.type === 'image')
  const revision = source.maskAssetRevision
  if (mask && (!asset?.url || !revision)) throw new Error('Choose a linked image for the fracture mask.')
  const request = { source, settings }
  return {
    fingerprint,
    prepare: (context: BakePreparationContext) => asset && revision
      ? withFractureMaskImage(asset, revision, context,
        maskRaster => prepareFractureGeometryCandidate({ ...request, maskRaster }, context))
      : prepareFractureGeometryCandidate(request, context),
  }
}
