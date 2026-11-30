import { MeshDeformationBinaryCodec, type MeshDeformationClip } from '@/lib/mesh2d'
import { editorResourceBudget } from '@/lib/resources/budget'
import { editorMediaPreparation } from '@/lib/resources/jobs'
import { BinaryClipAssetService, type BinaryClipAssetOptions } from '../binary/BinaryClipAssetService'

export type MeshDeformationAssetOptions = BinaryClipAssetOptions

/** Fixed-topology CHMD2D01 codec bound to the shared binary clip owner. Leases, cancellation and URL identity preserve the existing service contract. */
export class MeshDeformationAssetService extends BinaryClipAssetService<MeshDeformationClip> {
  constructor(options: MeshDeformationAssetOptions = {}) {
    const codec = new MeshDeformationBinaryCodec()
    super({ type: 'meshDeformation', label: 'mesh deformation clip', maxBytes: 64 * 1024 ** 2, peakMultiplier: 1,
      decode: buffer => codec.decode(buffer), bytes: clip => clip.byteLength }, options)
  }
}

/** Composition-root shared service; importing it starts no fetch or decode. */
export const meshDeformationAssetService = new MeshDeformationAssetService({ budget: editorResourceBudget, executor: editorMediaPreparation })
