import type { Asset } from '../../../asset/types'
import type { UvPoint } from '../../uv/modelUvChannels'
import { validUvTile } from '../../uv/uvTiles'
import { MAX_BAKE_DISTANCE, MAX_BAKE_NORMAL_SIDE, type BakeHitCounts } from './textureBakeSource'

/** One linear tangent-space PNG on an admitted UV tile. Coordinates, cage
 * policy and source label travel with the asset for inspection and rebaking. */
export interface NormalBakeRecord {
  readonly tile: number
  readonly assetId: string
  readonly uvChannelId: string
  readonly targetKey: string
  readonly size: UvPoint
  readonly profile: 'mikk-gltf-v1'
  readonly sourceName: string
  readonly outward: number
  readonly inward: number
  readonly counts: BakeHitCounts
}

export const GENERATED_NORMAL_ASSET = /^normal_bake_[0-9a-f]{32}$/

/** Check the scoped image sources introduced by a model detail draft. */
export function validGeneratedNormalAsset(asset: Asset): boolean {
  return GENERATED_NORMAL_ASSET.test(asset.id) && asset.type === 'image'
    && typeof asset.name === 'string' && asset.name.length > 0 && asset.name.length <= 160
    && /^data:image\/png;base64,iVBORw0KGgo[A-Za-z0-9+/]*={0,2}$/.test(asset.url)
    && asset.url.length <= MAX_BAKE_NORMAL_SIDE ** 2 * 8 + 4096
    && validSide(asset.width) && validSide(asset.height)
}

/** Validate bounded portable metadata without decoding PNG pixels. */
export function assertNormalBakeRecords(records?: readonly NormalBakeRecord[]): void {
  if (records === undefined) return
  if (!Array.isArray(records) || records.length > 129) throw new Error('Invalid normal bake count.')
  const tiles = new Set<number>()
  for (const record of records as readonly NormalBakeRecord[]) {
    if (!record || !validUvTile(record.tile) || tiles.has(record.tile) || record.profile !== 'mikk-gltf-v1'
      || typeof record.assetId !== 'string' || !record.assetId || record.assetId.length > 160
      || typeof record.uvChannelId !== 'string' || !/^uv_[a-zA-Z0-9_]{1,60}$/.test(record.uvChannelId)
      || typeof record.targetKey !== 'string' || !/^[a-f0-9]{16}$/.test(record.targetKey)
      || typeof record.sourceName !== 'string' || !record.sourceName.trim() || record.sourceName.length > 160
      || !Array.isArray(record.size) || record.size.length !== 2 || !record.size.every(validSide)
      || ![record.outward, record.inward].every(value => Number.isFinite(value) && value >= 0 && value <= MAX_BAKE_DISTANCE)
      || record.outward + record.inward <= 0 || !record.counts) throw new Error('Invalid normal bake metadata.')
    const counts = [record.counts.hit, record.counts.miss, record.counts.multiple, record.counts.uvOverlap]
    if (counts.some(count => !Number.isSafeInteger(count) || count < 0) || record.counts.hit < 1
      || counts.reduce((sum, count) => sum + count, 0) > record.size[0] * record.size[1]) throw new Error('Invalid normal bake coverage.')
    tiles.add(record.tile)
  }
}

/** Validate a side at the current bake/export resolution cap. */
function validSide(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= MAX_BAKE_NORMAL_SIDE
}
