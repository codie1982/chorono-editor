import type { ModelContentInstance, ModelInventory } from '../content/types'
import { MATERIAL_TEXTURE_PORTS, type MaterialTexturePortId } from '../material/materialGraph'
import { applyUvChannelEdit, MODEL_UV_ATTRIBUTES, validUvChannelHeader, validUvPoint, type ModelUvChannel, type ModelUvEdit } from './modelUvChannels'

export const IMPORTED_UV_POINT_LIMIT = 8192

/** Owner-scoped decoded mesh identity. Vertex indices already encode source
 * attribute seams and never weld geometrically coincident vertices here. */
export interface ImportedUvMesh {
  id: string
  vertexCount: number
  uvSets: readonly number[]
  /** Optional bitset when an indexed primitive uses only part of its accessor. */
  drawVertices?: Readonly<Uint32Array>
}

export interface ImportedUvChannel extends ModelUvChannel {
  /** Borrow this source attribute for all unedited vertices, including copies. */
  sourceSet: number
}

export interface ImportedUvSource {
  version: 1
  channels: readonly ImportedUvChannel[]
}

export type MaterialUvBindings = Partial<Record<MaterialTexturePortId, string>>

/** Resolve a source vertex index encoded as a stable point ID. */
export function importedUvPointIndex(id: string): number {
  return /^p(?:0|[1-9]\d{0,5})$/.test(id) ? Number(id.slice(1)) : -1
}

/** A point belongs to one decoded mesh's drawn vertex set. */
export function importedUvOwnsVertex(mesh: ImportedUvMesh, index: number): boolean {
  return index >= 0 && index < mesh.vertexCount
    && (!mesh.drawVertices || (mesh.drawVertices[index >>> 5] & (1 << (index & 31))) !== 0)
}

/** A default UV channel is implicit until an explicit edit is applied. */
export function importedUvChannels(mesh: ImportedUvMesh, source?: ImportedUvSource): readonly ImportedUvChannel[] {
  return source?.channels ?? mesh.uvSets.map(set => ({ id: `uv_source${set}`, name: `UV${set}`, set, sourceSet: set, points: {} }))
}

/** Validate the sparse channel records and bindings before asset resolution.
 * Exact geometry, slot and vertex references are checked by the inventory. */
export function assertImportedUvSource(instance: ModelContentInstance): void {
  const isRecord = (value: unknown) => !!value && typeof value === 'object' && !Array.isArray(value)
  for (const table of [instance.meshUvs, instance.materialUvBindings])
    if (table !== undefined && !isRecord(table)) throw new Error('Invalid imported UV source.')
  for (const [owner, meshes] of Object.entries(instance.meshUvs ?? {})) {
    if (!Object.hasOwn(instance.nodes, owner) || !isRecord(meshes)) throw new Error('Invalid imported UV owner.')
    for (const [id, source] of Object.entries(meshes)) {
      if (!/^g\d+$/.test(id) || !source || source.version !== 1 || !Array.isArray(source.channels)
        || !source.channels.length || source.channels.length > MODEL_UV_ATTRIBUTES.length) throw new Error('Invalid imported UV mesh source.')
      const ids = new Set<string>(), sets = new Set<number>()
      for (const channel of source.channels) {
        if (!validUvChannelHeader(channel, ids, sets) || !Number.isInteger(channel.sourceSet) || !MODEL_UV_ATTRIBUTES[channel.sourceSet])
          throw new Error('Invalid imported UV channel.')
        for (const [point, uv] of Object.entries(channel.points))
          if (importedUvPointIndex(point) < 0 || !validUvPoint(uv)) throw new Error('Invalid imported UV point.')
        ids.add(channel.id); sets.add(channel.set)
      }
    }
  }
  for (const [owner, slots] of Object.entries(instance.materialUvBindings ?? {})) {
    if (!Object.hasOwn(instance.nodes, owner) || !isRecord(slots)) throw new Error('Invalid material UV owner.')
    for (const [slot, requirements] of Object.entries(slots)) {
      if (!/^p\d+$/.test(slot) || !isRecord(requirements)) throw new Error('Invalid material UV slot.')
      for (const [port, channel] of Object.entries(requirements))
        if (!MATERIAL_TEXTURE_PORTS.some(({ id }) => port === id) || typeof channel !== 'string' || !/^uv_[a-zA-Z0-9_]{1,60}$/.test(channel))
          throw new Error('Invalid material UV channel binding.')
    }
  }
}

/** Check source revisions' primitive attributes, vertices and local channel
 * identities before render or draft publication. No fallback to UV0. */
export function assertImportedUvInventory(instance: ModelContentInstance, inventory: ModelInventory): void {
  for (const [owner, meshes] of Object.entries(instance.meshUvs ?? {})) {
    for (const [id, source] of Object.entries(meshes)) {
      const mesh = inventory.uvMeshes?.[owner]?.find(mesh => mesh.id === id)
      if (!mesh || !mesh.uvSets.length || mesh.vertexCount > IMPORTED_UV_POINT_LIMIT) throw new Error('Imported UV mesh is unavailable in this revision.')
      const channels = source.channels
      if (!mesh.uvSets.every(set => channels.some(channel => channel.id === `uv_source${set}` && channel.set === set && channel.sourceSet === set)))
        throw new Error('Imported UV source attributes cannot be removed or reassigned.')
      for (const channel of channels)
        if (!mesh.uvSets.includes(channel.sourceSet) || Object.keys(channel.points).some(id => !importedUvOwnsVertex(mesh, importedUvPointIndex(id))))
          throw new Error('Imported UV point or attribute is missing from this mesh.')
    }
  }
  for (const [owner, slots] of Object.entries(instance.materialUvBindings ?? {}))
    for (const [slotId, requirements] of Object.entries(slots)) {
      const slot = inventory.materialSlots?.[owner]?.find(slot => slot.id === slotId)
      const mesh = inventory.uvMeshes?.[owner]?.find(mesh => mesh.id === slot?.meshId)
      if (!mesh || Object.values(requirements).some(id => !importedUvChannels(mesh, instance.meshUvs?.[owner]?.[mesh.id]).some(channel => channel.id === id)))
        throw new Error('Material UV binding refers to a missing channel on this mesh.')
    }
}

/** Apply one UV edit to a selected, unlocked imported mesh. Store only changed
 * coordinates and channel metadata. A separately placed node keeps its own fit. */
export function editImportedUv(instance: ModelContentInstance, inventory: ModelInventory, owner: string, meshId: string, edit: ModelUvEdit) {
  const mesh = inventory.uvMeshes?.[owner]?.find(mesh => mesh.id === meshId)
  if (!mesh || !mesh.uvSets.length || mesh.vertexCount > IMPORTED_UV_POINT_LIMIT || instance.revision !== inventory.revision
    || instance.frozen || !instance.nodes[owner] || instance.nodes[owner].frozen) throw new Error('Select a supported editable imported mesh.')
  const meshes = instance.meshUvs?.[owner]
  const { channels, selected } = applyUvChannelEdit(importedUvChannels(mesh, meshes?.[meshId]), edit,
    (_, point) => importedUvOwnsVertex(mesh, importedUvPointIndex(point)))
  const source: ImportedUvSource = { version: 1, channels }
  const next = { ...instance, meshUvs: { ...instance.meshUvs, [owner]: { ...meshes, [meshId]: source } } }
  assertImportedUvSource(next)
  assertImportedUvInventory(next, inventory)
  return { instance: next, selected }
}

/** Bind one PBR texture input to the direct primitive's local channel. Empty
 * selection restores the authored material sampler for only this assignment. */
export function bindImportedMaterialUv(instance: ModelContentInstance, inventory: ModelInventory, owner: string,
  slot: string, port: MaterialTexturePortId, channel: string) {
  if (instance.revision !== inventory.revision || instance.frozen || !instance.nodes[owner] || instance.nodes[owner].frozen)
    throw new Error('Select an editable imported material slot.')
  const bindings = { ...instance.materialUvBindings }
  const slots = { ...bindings[owner] }
  const requirements = { ...slots[slot] }
  if (channel) requirements[port] = channel
  else delete requirements[port]
  if (Object.keys(requirements).length) slots[slot] = requirements
  else delete slots[slot]
  if (Object.keys(slots).length) bindings[owner] = slots
  else delete bindings[owner]
  const next = { ...instance, materialUvBindings: bindings }
  assertImportedUvSource(next)
  assertImportedUvInventory(next, inventory)
  return next
}
