import { BufferAttribute, type BufferGeometry } from 'three'
import { editorResourceBudget, type ResourceReservation } from '../../resources/budget'
import { importedCornerPoint } from '../uv/importedUvCornerPatch'
import type { ImportedUvChannel } from '../uv/importedUvChannels'
import { writeModelBakeTangents } from './modelBakeTangents'
import { MODEL_UV_ATTRIBUTES } from '../uv/modelUvChannels'

interface GeometryEntry {
  geometry: BufferGeometry
  reservation: ResourceReservation
}

/** Owns one pose's optional geometry copies with stable face order. UV edits are
 * keyed by decoded geometry and actual coordinate patches, independent of
 * channel labels and UI order. A failed sample releases only staged copies. */
export class ModelPoseUvGeometry {
  private readonly entries = new Map<string, GeometryEntry>()
  private readonly used = new Set<string>()
  private readonly staged = new Set<string>()

  /** Prepare UVs and, when needed, reject source tangents tied to an outdated
   * sampling basis. Corner overrides expand indexed streams in source order
   * while preserving groups, skinning and morph data. */
  resolve(source: BufferGeometry, channels: readonly ImportedUvChannel[], deriveTangents: boolean, normalSets?: readonly (number | undefined)[]): BufferGeometry {
    if (!channels.length && !deriveTangents && !normalSets) return source
    const changes = channels.slice().sort((a, b) => a.set - b.set)
    const key = JSON.stringify([source.uuid, deriveTangents, normalSets, changes.map(({ set, sourceSet, points, corners, welds }) => ({ set, sourceSet, points, corners, welds }))])
    this.used.add(key)
    const cached = this.entries.get(key)
    if (cached) return cached.geometry
    const index = source.index
    const split = !!index && (!!normalSets || changes.some(channel => Object.keys(channel.corners ?? {}).length > 0))
    const count = split ? index.count : source.getAttribute('position').count
    const attributes = [...Object.values(source.attributes), ...Object.values(source.morphAttributes).flat()]
    const attributeBytes = attributes.reduce((total, attr) => total + (split ? count * attr.itemSize * attr.array.BYTES_PER_ELEMENT : attr.array.byteLength), 0)
    const bytes = 2048 + (split ? 0 : index?.array.byteLength ?? 0) + changes.length * count * 8 + attributeBytes + (normalSets ? count * 28 : 0)
    const reservation = editorResourceBudget.reserve('derived', bytes)
    if (!reservation) throw new Error('Imported UV edits exceed the managed geometry budget.')
    let geometry: BufferGeometry | undefined
    try {
      geometry = split ? source.toNonIndexed() : source.clone()
      if (split) {
        geometry.name = source.name
        geometry.userData = source.userData
        geometry.setDrawRange(source.drawRange.start, source.drawRange.count)
        geometry.boundingBox = source.boundingBox?.clone() ?? null
        geometry.boundingSphere = source.boundingSphere?.clone() ?? null
      }
      for (const channel of changes) {
        const baseline = source.getAttribute(MODEL_UV_ATTRIBUTES[channel.sourceSet])
        const coordinates = new Float32Array(count * 2)
        for (let i = 0; i < count; i++) {
          const vertex = split ? index.getX(i) : i
          const point = importedCornerPoint(channel, `c${i}`)
          const uv = point === undefined ? channel.points[`p${vertex}`] : channel.corners?.[point]
          coordinates[2 * i] = uv ? uv[0] : baseline.getX(vertex)
          coordinates[2 * i + 1] = uv ? 1 - uv[1] : baseline.getY(vertex)
        }
        geometry.setAttribute(MODEL_UV_ATTRIBUTES[channel.set], new BufferAttribute(coordinates, 2))
      }
      if (deriveTangents) geometry.deleteAttribute('tangent')
      if (normalSets) writeModelBakeTangents(geometry, normalSets)
      reservation.commit()
      this.entries.set(key, { geometry, reservation })
      this.staged.add(key)
      return geometry
    } catch (error) {
      geometry?.dispose(); reservation.release()
      throw error
    }
  }

  /** Keep the last successful pose while releasing failed staged acquisitions. */
  finishSample(committed: boolean): void {
    for (const [key, entry] of Array.from(this.entries))
      if (committed ? !this.used.has(key) : this.staged.has(key)) this.release(key, entry)
    this.used.clear(); this.staged.clear()
  }

  /** Release pose-owned handles without disposing the decoded mesh. */
  dispose(): void {
    for (const [key, entry] of Array.from(this.entries)) this.release(key, entry)
  }

  private release(key: string, entry: GeometryEntry): void {
    this.entries.delete(key)
    entry.geometry.dispose()
    entry.reservation.release()
  }
}
