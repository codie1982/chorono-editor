import type { UvPoint } from '../../uv/modelUvChannels'
import { MAX_REPROJECT_EDGE, type ReprojectionMipProfile, type ReprojectPort } from './textureReprojection'

/** Portable snapshot for one assignment's output port. The source Texture Set
 * and its layers remain editable. Keys identify the two UV registrations. */
export interface TextureReprojectionRecord {
  readonly port: ReprojectPort
  readonly assetId: string
  readonly sourceUvChannelId: string
  readonly targetUvChannelId: string
  readonly sourceKey: string
  readonly targetKey: string
  readonly size: UvPoint
  readonly mip?: ReprojectionMipProfile
}

export const REPROJECT_PORTS = ['map', 'normalMap'] as const

/** Admit at most one flattened tile-1001 snapshot per supported channel. */
export function assertReprojectionRecords(records: readonly TextureReprojectionRecord[] | undefined): void {
  if (records === undefined) return
  if (!Array.isArray(records) || records.length > REPROJECT_PORTS.length) throw new Error('Invalid texture reprojection count.')
  const ports = new Set<ReprojectPort>()
  for (const record of records as readonly TextureReprojectionRecord[]) {
    if (!record || !REPROJECT_PORTS.includes(record.port) || ports.has(record.port)
      || typeof record.assetId !== 'string' || !record.assetId || record.assetId.length > 160
      || ![record.sourceUvChannelId, record.targetUvChannelId].every(id => typeof id === 'string' && /^uv_[a-zA-Z0-9_]{1,60}$/.test(id))
      || record.sourceUvChannelId === record.targetUvChannelId
      || ![record.sourceKey, record.targetKey].every(key => typeof key === 'string' && /^[a-f0-9]{16}$/.test(key))
      || !Array.isArray(record.size) || record.size.length !== 2
      || !record.size.every(side => Number.isSafeInteger(side) && side > 0 && side <= MAX_REPROJECT_EDGE))
      throw new Error('Invalid texture reprojection metadata.')
    const mip = record.mip
    if (mip && (![mip.level, mip.sampledLevel].every(level => Number.isInteger(level) && level >= 0 && level <= 9)
      || ![mip.requiredGap, mip.requiredBorder].every(pixels => Number.isSafeInteger(pixels) && pixels > 0)
      || !Number.isFinite(mip.edgeClearance) || mip.edgeClearance + 1e-7 < mip.requiredBorder
      || mip.minimumGap !== undefined && (!Number.isFinite(mip.minimumGap) || mip.minimumGap + 1e-7 < mip.requiredGap)))
      throw new Error('Invalid mip padding in the reprojected texture.')
    ports.add(record.port)
  }
}
