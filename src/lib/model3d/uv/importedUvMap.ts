import { readUvMapSettings, type UvMapSettings } from '../modeling/stack/UvMapModifier'
import { patchImportedCornerPoints } from './importedUvCornerPatch'
import type { ImportedUvChannel } from './importedUvChannels'
import { patchUvWinding } from './modelUvChannels'
import type { UvProjectionFace } from './uvProjection'
import { projectUvInFrame } from './uvProjectionFrame'

const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
export const IMPORTED_UV_MAP_LIMIT = 8

/** An imported mesh keeps its original UV assignments. The owning imported
 * instance already fixes the asset revision and the mesh ID. */
export interface ImportedUvMap {
  readonly id: string
  readonly enabled: boolean
  readonly settings: UvMapSettings
}

/** Validate the optional projection stack against this mesh's own channels. */
export function assertImportedUvMaps(maps: readonly ImportedUvMap[] | undefined, channels: readonly ImportedUvChannel[]): void {
  if (maps === undefined) return
  if (!Array.isArray(maps) || maps.length > IMPORTED_UV_MAP_LIMIT) throw new Error('Invalid imported UVW Map stack.')
  const ids = new Set<string>()
  for (const record of maps) {
    if (!record || typeof record.id !== 'string' || !/^uvw_[a-z0-9]{1,48}$/.test(record.id) || ids.has(record.id)
      || typeof record.enabled !== 'boolean' || !record.settings || typeof record.settings !== 'object')
      throw new Error('Invalid imported UVW Map record.')
    const settings = readUvMapSettings(record.settings as unknown as Readonly<Record<string, unknown>>)
    if (settings.scope || settings.mapping.kind === 'xyz') throw new Error('Imported UVW Maps address a whole mesh and a two-dimensional UV channel.')
    if (!channels.some(channel => channel.id === settings.channelId)) throw new Error('An imported UVW Map channel is missing.')
    ids.add(record.id)
  }
}

/** Apply bounded object-local projector records in display order before skin
 * or morph. The returned UV corners are an evaluated view, not saved source. */
export function evaluateImportedUvMaps(channels: readonly ImportedUvChannel[], maps: readonly ImportedUvMap[],
  faces: readonly UvProjectionFace[]): readonly ImportedUvChannel[] {
  if (!maps.some(map => map.enabled)) return channels
  const ids = new Set(faces.map(face => face.id))
  const winding = Object.fromEntries(faces.map(face => [face.id, null]))
  return maps.reduce((output, map) => {
    if (!map.enabled) return output
    const { mapping, frame, channelId } = map.settings
    if (mapping.kind === 'xyz') throw new Error('XYZ to UVW is unavailable on this imported mesh.')
    const projected = projectUvInFrame(faces, ids, mapping, frame, identity)
    if (!Object.keys(projected).length) throw new Error('The imported mesh has no usable UVW Map faces.')
    return output.map(channel => channel.id === channelId
      ? patchUvWinding(patchImportedCornerPoints(channel, projected), winding) : channel)
  }, channels)
}
