import type { BufferGeometry } from 'three'
import { hashCanonicalRecords } from '../../hash/CanonicalRecordHash'
import { modelTextureImage } from './modelTextureImage'
import { modelBakeTargetKey } from './modelBakeTangents'
import type { ModelTextureStackBinding } from '../texture/modelTextureStackBinding'
import type { TextureReprojectionRecord } from '../texture/reproject/reprojectionRecords'
import type { ReprojectPort } from '../texture/reproject/textureReprojection'
import type { ModelUvChannel } from '../uv/modelUvChannels'

export interface ModelReprojectedImage {
  readonly record: TextureReprojectionRecord
  readonly uvSet: number
  readonly image: NonNullable<ReturnType<ModelTextureStackBinding['image']>>
}

export type ModelReprojectedMaps = Partial<Record<ReprojectPort, ModelReprojectedImage>>

/** Tie a transfer to the exact draw registration, including slot ranges. */
export function modelReprojectionKey(geometry: BufferGeometry, uvSet: number): string {
  return hashCanonicalRecords('texture-reprojection-v1', [
    modelBakeTargetKey(geometry, uvSet), JSON.stringify(geometry.drawRange), JSON.stringify(geometry.groups),
  ])
}

/** Return the matched destination channel for a current snapshot. The same
 * gate is used for viewport, binary export and the export report. */
export function currentModelReprojection(geometry: BufferGeometry, channels: readonly ModelUvChannel[],
  record: TextureReprojectionRecord): ModelUvChannel | undefined {
  const source = channels.find(channel => channel.id === record.sourceUvChannelId)
  const target = channels.find(channel => channel.id === record.targetUvChannelId)
  if (!source || !target || modelReprojectionKey(geometry, source.set) !== record.sourceKey
    || modelReprojectionKey(geometry, target.set) !== record.targetKey) return undefined
  return target
}

/** Resolve only current per-port snapshots. Fall back to the authored source
 * for stale registrations. A final export waits for a valid linked image. */
export function bindModelReprojections(geometry: BufferGeometry, channels: readonly ModelUvChannel[],
  stack?: ModelTextureStackBinding): ModelReprojectedMaps | undefined {
  if (!stack?.set.reprojections?.length) return undefined
  const out: ModelReprojectedMaps = {}
  for (const record of stack.set.reprojections) {
    const target = currentModelReprojection(geometry, channels, record)
    if (!target) continue
    const image = stack.image(record.assetId)
    if (image && modelTextureImage(image)) out[record.port] = { record, uvSet: target.set, image }
    else if (stack.requireImage) throw new Error('Wait for the reprojected texture before exporting.')
  }
  return out
}
