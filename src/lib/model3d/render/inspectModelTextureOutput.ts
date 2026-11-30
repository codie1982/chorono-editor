import type { BufferGeometry } from 'three'
import { MESH_BAKE_FIELDS, MESH_BAKE_PORTS } from '../texture/bake/meshBakeRecords'
import { modelTextureTileSizes, type ModelTextureSet } from '../texture/modelTextureSets'
import type { ModelUvChannel } from '../uv/modelUvChannels'
import type { GlbTextureNotice } from './modelGlbReport'
import { modelBakeTargetKey } from './modelBakeTangents'
import { currentModelReprojection } from './modelReprojectionBinding'

/** Inspect the same geometry and portable conditions used by live sampling.
 * The report is read-only. When a bake is stale, GLB uses the remaining
 * authored material input and carries a visible notice about the omission. */
export function inspectModelTextureOutput(object: string, geometry: BufferGeometry, channels: readonly ModelUvChannel[],
  set: ModelTextureSet): GlbTextureNotice[] {
  const notices: GlbTextureNotice[] = []
  const uv = channels.find(channel => channel.id === set.uvChannelId)
  const sizes = modelTextureTileSizes(set, uv)
  for (const port of MESH_BAKE_PORTS) {
    for (const bake of set[MESH_BAKE_FIELDS[port]] ?? []) {
      if (uv && bake.uvChannelId === uv.id && Object.hasOwn(sizes, bake.tile)
        && bake.targetKey === modelBakeTargetKey(geometry, uv.set)) continue
      notices.push({ object, port, action: 'rebake', tile: bake.tile, detail: 'The bake UV, tile or mesh registration changed.' })
    }
  }
  for (const record of set.reprojections ?? []) {
    if (!currentModelReprojection(geometry, channels, record))
      notices.push({ object, port: record.port, action: 'reproject', tile: 1001, detail: 'The source or destination UV registration changed.' })
  }
  return notices
}
