import { MAX_REPROJECT_EDGE } from '../reproject/textureReprojection'
import type { Asset } from '../../../asset/types'
import type { UvPoint } from '../../uv/modelUvChannels'
import { validUvTile } from '../../uv/uvTiles'
import { validBakeOutputSize } from './textureBakeOutput'
import { MAX_BAKE_DISTANCE, MIN_AO_RADIUS, type BakeHitCounts, type MeshBakeMode } from './textureBakeSource'

/** An assignment-owned linear PNG and the settings that produced it.
 * Bounds, cage and radius use the evaluated scene's coordinate space. */
export interface MeshBakeRecordBase {
  readonly tile: number
  readonly assetId: string
  readonly uvChannelId: string
  readonly targetKey: string
  readonly size: UvPoint
  readonly sourceName: string
  readonly outward: number
  readonly inward: number
  readonly counts: BakeHitCounts
}

export interface NormalBakeRecord extends MeshBakeRecordBase {
  readonly profile: 'mikk-gltf-v1'
}

export interface AoBakeRecord extends MeshBakeRecordBase {
  readonly profile: 'hemisphere-ao-v1'
  readonly radius: number
}

export type MeshBakePort = 'normalMap' | 'aoMap'
export type MeshBakeRecord = NormalBakeRecord | AoBakeRecord

export const MESH_BAKE_PORTS = ['normalMap', 'aoMap'] as const
export const MESH_BAKE_FIELDS = { normalMap: 'normalBakes', aoMap: 'aoBakes' } as const
const generatedNormal = /^normal_bake_[0-9a-f]{32}$/
const generatedAo = /^ao_bake_[0-9a-f]{32}$/
const generatedReprojection = /^uv_reproject_[0-9a-f]{32}$/

/** Check PNG assets introduced by the model detail draft before publication. */
export function validGeneratedTextureAsset(asset: Asset): boolean {
  const meshMap = generatedNormal.test(asset.id) || generatedAo.test(asset.id)
  const validSize = meshMap ? validBakeOutputSize(asset.width, asset.height)
    : generatedReprojection.test(asset.id) && validSide(asset.width, MAX_REPROJECT_EDGE) && validSide(asset.height, MAX_REPROJECT_EDGE)
  return validSize && asset.type === 'image'
    && typeof asset.name === 'string' && asset.name.length > 0 && asset.name.length <= 160
    && asset.url.length <= asset.width! * asset.height! * 8 + 4096
    && /^data:image\/png;base64,iVBORw0KGgo[A-Za-z0-9+/]*={0,2}$/.test(asset.url)
}

/** Validate bounded portable metadata, unique tiles and coverage without
 * decoding images. The declared mode fixes the saved transfer profile. */
export function assertMeshBakeRecords(records: readonly MeshBakeRecord[] | undefined, mode: MeshBakeMode): void {
  if (records === undefined) return
  if (!Array.isArray(records) || records.length > 129) throw new Error('Invalid mesh bake count.')
  const tiles = new Set<number>()
  for (const record of records as readonly MeshBakeRecord[]) {
    const validProfile = mode === 'normal' ? record?.profile === 'mikk-gltf-v1'
      : record?.profile === 'hemisphere-ao-v1' && Number.isFinite(record.radius) && record.radius >= MIN_AO_RADIUS && record.radius <= MAX_BAKE_DISTANCE
    if (!record || !validUvTile(record.tile) || tiles.has(record.tile) || !validProfile
      || typeof record.assetId !== 'string' || !record.assetId || record.assetId.length > 160
      || typeof record.uvChannelId !== 'string' || !/^uv_[a-zA-Z0-9_]{1,60}$/.test(record.uvChannelId)
      || typeof record.targetKey !== 'string' || !/^[a-f0-9]{16}$/.test(record.targetKey)
      || typeof record.sourceName !== 'string' || !record.sourceName.trim() || record.sourceName.length > 160
      || !Array.isArray(record.size) || record.size.length !== 2 || !validBakeOutputSize(record.size[0], record.size[1])
      || ![record.outward, record.inward].every(value => Number.isFinite(value) && value >= 0 && value <= MAX_BAKE_DISTANCE)
      || record.outward + record.inward <= 0 || !record.counts) throw new Error('Invalid mesh bake metadata.')
    const counts = [record.counts.hit, record.counts.miss, record.counts.multiple, record.counts.uvOverlap]
    if (counts.some(count => !Number.isSafeInteger(count) || count < 0) || record.counts.hit < 1
      || counts.reduce((sum, count) => sum + count, 0) > record.size[0] * record.size[1]) throw new Error('Invalid mesh bake coverage.')
    tiles.add(record.tile)
  }
}

/** Check an integer encoded side against its bake profile. */
function validSide(value: unknown, cap: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= cap
}
