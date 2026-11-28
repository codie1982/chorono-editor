import type { BufferGeometry } from 'three'
import { hashCanonicalRecords } from '../../hash/CanonicalRecordHash'
import type { MeshSnapshot } from '../modeling/poly/meshSnapshot'
import { topologyFingerprint } from '../modeling/stack/contracts'
import { MODEL_UV_ATTRIBUTES } from '../uv/modelUvChannels'
import { MAX_TEXTURE_FACE_IDS } from '../texture/textureLayerSource'
import type { TextureFaceIdSource, TextureFaceIdTriangle } from '../texture/textureFaceIds'

/** Stable across native UV edits and parametric resizing. Connectivity
 * changes invalidate authored polygons rather than reusing their ordinals. */
export function nativeTextureTopology(topology: MeshSnapshot): string {
  return hashCanonicalRecords('native-texture-faces-v1', [topologyFingerprint(topology)])
}

/** Imported face ordinals belong to the original revision and mesh. Derived
 * corner splitting preserves their order. */
export function importedTextureTopology(revision: string, nodeId: string, meshId: string): string {
  return hashCanonicalRecords('imported-texture-faces-v1', [revision, nodeId, meshId])
}

/** Borrow an evaluated geometry for this sample. Extract only addresses that
 * the current material slot owns, including indexed and non-indexed inputs.
 * The key scopes the atlas cache to both evaluated UVs and slot membership. */
export function modelTextureFaceSource(geometry: BufferGeometry, uvSet: number, topology: string,
  slotKey: string, slotIndex?: number, native?: { faceSlots?: Readonly<Record<string, string>>; slotId: string; faceAliases?: ReadonlyMap<string, string> }): TextureFaceIdSource {
  return {
    topology,
    key: JSON.stringify([geometry.uuid, uvSet, slotKey, native?.faceSlots]),
    read: options => {
      const uv = geometry.getAttribute(MODEL_UV_ATTRIBUTES[uvSet])
      if (!uv) return { topology, triangles: [] }
      const stream = geometry.index
      const length = stream?.count ?? uv.count
      const draw = geometry.drawRange
      const groups = slotIndex === undefined ? [{ start: 0, count: length }]
        : geometry.groups.filter(group => group.materialIndex === slotIndex)
      const triangles: TextureFaceIdTriangle[] = []
      const names: readonly string[] | undefined = native ? geometry.userData.choronoFaceIds : undefined
      for (const group of groups) {
        const end = Math.min(length, draw.start + draw.count, group.start + group.count)
        for (let i = Math.max(draw.start, group.start); i + 2 < end; i += 3) {
          const ordinal = Math.floor(i / 3)
          const id = names?.[ordinal] ?? `f${ordinal}`
          if (native && (native.faceSlots?.[id] ?? 'base') !== native.slotId) continue
          if (triangles.length >= MAX_TEXTURE_FACE_IDS) {
            if (options?.allowPartial) return { topology, triangles, partial: true }
            throw new Error('Texture face IDs support up to 8192 triangles per assignment.')
          }
          const point = (index: number) => {
            const vertex = stream?.getX(index) ?? index
            return [uv.getX(vertex), 1 - uv.getY(vertex)] as const
          }
          triangles.push({ id: native?.faceAliases?.get(id) ?? id, ordinal, uv: [point(i), point(i + 1), point(i + 2)] })
        }
      }
      return { topology, triangles }
    },
  }
}
