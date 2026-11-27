import { Float32BufferAttribute, type BufferGeometry } from 'three'
import { editorResourceBudget, type ResourceReservation } from '../../resources/budget'
import { importedUvPointIndex, type ImportedUvChannel } from '../uv/importedUvChannels'
import { MODEL_UV_ATTRIBUTES } from '../uv/modelUvChannels'

interface GeometryEntry {
  geometry: BufferGeometry
  reservation: ResourceReservation
}

/** Owns one pose's optional topology-preserving geometry copies. UV edits are
 * keyed by decoded geometry and actual coordinate patches, independent of
 * channel labels and UI order. A failed sample releases only staged copies. */
export class ModelPoseUvGeometry {
  private readonly entries = new Map<string, GeometryEntry>()
  private readonly used = new Set<string>()
  private readonly staged = new Set<string>()

  /** Prepare UVs and, when needed, reject source tangents tied to an outdated
   * sampling basis. Other attributes, topology, skin and morph data are cloned. */
  resolve(source: BufferGeometry, channels: readonly ImportedUvChannel[], deriveTangents: boolean): BufferGeometry {
    if (!channels.length && !deriveTangents) return source
    const changes = channels.slice().sort((a, b) => a.set - b.set)
    const key = JSON.stringify([source.uuid, deriveTangents, changes.map(({ set, sourceSet, points }) => ({ set, sourceSet, points }))])
    this.used.add(key)
    const cached = this.entries.get(key)
    if (cached) return cached.geometry
    const attributes = [...Object.values(source.attributes), ...Object.values(source.morphAttributes).flat()]
    const uvBytes = changes.length * source.getAttribute('position').count * 8
    const bytes = 2048 + (source.index?.array.byteLength ?? 0) + uvBytes + attributes.reduce((total, attr) => total + attr.array.byteLength, 0)
    const reservation = editorResourceBudget.reserve('derived', bytes)
    if (!reservation) throw new Error('Imported UV edits exceed the managed geometry budget.')
    let geometry: BufferGeometry | undefined
    try {
      geometry = source.clone()
      for (const channel of changes) {
        const baseline = source.getAttribute(MODEL_UV_ATTRIBUTES[channel.sourceSet])
        const coordinates = new Float32Array(baseline.count * 2)
        for (let i = 0; i < baseline.count; i++) {
          coordinates[2 * i] = baseline.getX(i)
          coordinates[2 * i + 1] = baseline.getY(i)
        }
        for (const [id, [u, v]] of Object.entries(channel.points)) {
          const index = 2 * importedUvPointIndex(id)
          coordinates[index] = u
          coordinates[index + 1] = 1 - v
        }
        geometry.setAttribute(MODEL_UV_ATTRIBUTES[channel.set], new Float32BufferAttribute(coordinates, 2))
      }
      if (deriveTangents) geometry.deleteAttribute('tangent')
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
