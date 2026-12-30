import { assertImportedUvMaps, type ImportedUvMap } from './importedUvMap'
import type { ModelContentInstance, ModelInventory } from '../content/types'
import { patchImportedCornerPoints } from './importedUvCornerPatch'
import type { UvCornerJoin, UvCornerWriteOptions } from './uvCornerEdit'
import { uvPackingFaces } from './pack/uvPackingSource'
import { MATERIAL_TEXTURE_PORTS, type MaterialTexturePortId } from '../material/materialGraph'
import { applyUvChannelEdit, patchUvEdges, patchUvWinding, MODEL_UV_ATTRIBUTES, validUvChannelHeader, validUvPoint, type ModelUvChannel, type ModelUvEdit, type UvEdgeEdit, type UvPin, type UvPoint } from './modelUvChannels'

export const IMPORTED_UV_POINT_LIMIT = 8192
export const IMPORTED_UV_FACE_LIMIT = 8192

/** Owner-scoped decoded mesh identity. Vertex indices already encode source
 * attribute seams and never weld geometrically coincident vertices here. */
export interface ImportedUvMesh {
  /** Skeleton index order for an imported skinned primitive. */
  skinJoints?:readonly string[]
  id: string
  vertexCount: number
  triangleCount: number
  uvSets: readonly number[]
  /** Edges of the decoded primitive within the UV editing budget. */
  edgeIds?: ReadonlySet<string>
  /** Exact source vertex ownership in decoded triangle-corner order. */
  cornerVertices?: Readonly<Uint16Array>
  /** Optional bitset when an indexed primitive uses only part of its accessor. */
  drawVertices?: Readonly<Uint32Array>
}

export interface ImportedUvChannel extends ModelUvChannel {
  /** Borrow this source attribute for all unedited vertices, including copies. */
  sourceSet: number
  /** Face-corner seams keyed by c followed by the source triangle-corner ordinal. */
  corners?: Readonly<Record<string, UvPoint>>
  /** Explicit shared point ownership. Each alias refers directly to a
   * coordinate in corners with the same backing vertex index. */
  welds?: Readonly<Record<string, string>>
}

export interface ImportedUvSource {
  version: 1
  channels: readonly ImportedUvChannel[]
  maps?: readonly ImportedUvMap[]
}

export type MaterialUvBindings = Partial<Record<MaterialTexturePortId, string>>

/** Resolve a source vertex index encoded as a stable point ID. */
export function importedUvPointIndex(id: string): number {
  return /^p(?:0|[1-9]\d{0,5})$/.test(id) ? Number(id.slice(1)) : -1
}

/** Decode a corner ordinal independently of its shared vertex index. */
export function importedUvCornerIndex(id: string): number {
  return /^c(?:0|[1-9]\d{0,5})$/.test(id) ? Number(id.slice(1)) : -1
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
      assertImportedUvMaps(source.maps, source.channels)
      const ids = new Set<string>(), sets = new Set<number>()
      for (const channel of source.channels) {
        if (!validUvChannelHeader(channel, ids, sets) || !Number.isInteger(channel.sourceSet) || !MODEL_UV_ATTRIBUTES[channel.sourceSet])
          throw new Error('Invalid imported UV channel.')
        for (const [point, uv] of Object.entries(channel.points))
          if (importedUvPointIndex(point) < 0 || !validUvPoint(uv)) throw new Error('Invalid imported UV point.')
        if (Object.keys(channel.pins ?? {}).some(id => importedUvCornerIndex(id) < 0))
          throw new Error('Invalid imported UV pin corner.')
        if (channel.corners !== undefined) {
          if (!isRecord(channel.corners)) throw new Error('Invalid imported UV corners.')
          for (const [id, uv] of Object.entries(channel.corners))
            if (importedUvCornerIndex(id) < 0 || !validUvPoint(uv)) throw new Error('Invalid imported UV corner.')
        }
        if (channel.welds !== undefined) {
          if (!isRecord(channel.welds) || Object.keys(channel.welds).length > IMPORTED_UV_FACE_LIMIT * 3)
            throw new Error('Invalid imported UV welds.')
          for (const [corner, point] of Object.entries(channel.welds)) {
            if (importedUvCornerIndex(corner) < 0 || typeof point !== 'string' || importedUvCornerIndex(point) < 0
              || !channel.corners || !Object.hasOwn(channel.corners, point) || Object.hasOwn(channel.corners, corner))
              throw new Error('Invalid imported UV weld ownership.')
          }
        }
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
      if (source.maps?.length && mesh.triangleCount > IMPORTED_UV_FACE_LIMIT)
        throw new Error('The imported UVW Map exceeds the editable triangle limit.')
      if (!mesh.uvSets.every(set => channels.some(channel => channel.id === `uv_source${set}` && channel.set === set && channel.sourceSet === set)))
        throw new Error('Imported UV source attributes cannot be removed or reassigned.')
      for (const channel of channels) {
        if (!mesh.uvSets.includes(channel.sourceSet) || Object.keys(channel.points).some(id => !importedUvOwnsVertex(mesh, importedUvPointIndex(id))))
          throw new Error('Imported UV point or attribute is missing from this mesh.')
        if ([...(channel.seams ?? []), ...(channel.cuts ?? [])].some(id => !mesh.edgeIds?.has(id)))
          throw new Error('A UV edge is missing from this mesh revision.')
        if (Object.keys(channel.winding ?? {}).some(id => mesh.triangleCount > IMPORTED_UV_FACE_LIMIT || Number(id.slice(1)) >= mesh.triangleCount))
          throw new Error('A UV winding face is missing from this mesh revision.')
        if (uvPackingFaces(channel.packing).some(id => mesh.triangleCount > IMPORTED_UV_FACE_LIMIT || Number(id.slice(1)) >= mesh.triangleCount))
          throw new Error('A pack policy face is missing from this mesh revision.')
        if (Object.keys(channel.pins ?? {}).some(id => mesh.triangleCount > IMPORTED_UV_FACE_LIMIT
          || importedUvCornerIndex(id) >= mesh.triangleCount * 3)) throw new Error('A UV pin is missing from this mesh revision.')
        if (channel.corners && (mesh.triangleCount > IMPORTED_UV_FACE_LIMIT
          || Object.keys(channel.corners).some(id => importedUvCornerIndex(id) >= mesh.triangleCount * 3)))
          throw new Error('Imported UV corner is missing or exceeds the supported face count.')
        for (const [corner, point] of Object.entries(channel.welds ?? {})) {
          const vertices = mesh.cornerVertices
          const a = importedUvCornerIndex(corner), b = importedUvCornerIndex(point)
          if (!vertices || a < 0 || b < 0 || a >= vertices.length || b >= vertices.length || vertices[a] !== vertices[b])
            throw new Error('Imported UV weld crosses source vertex ownership.')
        }
      }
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

/** Resolve an unlocked, supported direct mesh for source edits. */
function editableUvMesh(instance: ModelContentInstance, inventory: ModelInventory, owner: string, meshId: string): ImportedUvMesh {
  const mesh = inventory.uvMeshes?.[owner]?.find(mesh => mesh.id === meshId)
  if (!mesh || !mesh.uvSets.length || mesh.vertexCount > IMPORTED_UV_POINT_LIMIT || instance.revision !== inventory.revision
    || instance.frozen || !instance.nodes[owner] || instance.nodes[owner].frozen) throw new Error('Select a supported editable imported mesh.')
  return mesh
}

/** Validate and publish only the selected mesh's edited channel records. */
function putUvChannels(instance: ModelContentInstance, inventory: ModelInventory, owner: string, meshId: string,
  channels: readonly ImportedUvChannel[], maps = instance.meshUvs?.[owner]?.[meshId]?.maps): ModelContentInstance {
  const meshes = instance.meshUvs?.[owner]
  const source: ImportedUvSource = { version: 1, channels, ...(maps?.length && { maps }) }
  const next = { ...instance, meshUvs: { ...instance.meshUvs, [owner]: { ...meshes, [meshId]: source } } }
  assertImportedUvSource(next)
  assertImportedUvInventory(next, inventory)
  return next
}

/** Replace one exact imported mesh's projector list, preserving authored
 * coordinates. Callers validate the preview against the borrowed rest mesh first. */
export function writeImportedUvMaps(instance: ModelContentInstance, inventory: ModelInventory, owner: string, meshId: string,
  maps: readonly ImportedUvMap[]): ModelContentInstance {
  const mesh = editableUvMesh(instance, inventory, owner, meshId)
  return putUvChannels(instance, inventory, owner, meshId, importedUvChannels(mesh, instance.meshUvs?.[owner]?.[meshId]), maps)
}

/** Apply one fixed-topology edit to an imported channel or a split corner. */
export function editImportedUv(instance: ModelContentInstance, inventory: ModelInventory, owner: string, meshId: string, edit: ModelUvEdit) {
  const mesh = editableUvMesh(instance, inventory, owner, meshId)
  const basis = importedUvChannels(mesh, instance.meshUvs?.[owner]?.[meshId])
  if (edit.kind === 'point' && importedUvCornerIndex(edit.pointId) >= 0) {
    const channel = basis.find(channel => channel.id === edit.channelId)
    if (!channel?.corners?.[edit.pointId]) throw new Error('The UV corner no longer exists.')
    const channels = basis.map(entry => entry === channel ? { ...entry, corners: { ...entry.corners, [edit.pointId]: edit.uv } } : entry)
    return { instance: putUvChannels(instance, inventory, owner, meshId, channels), selected: edit.channelId }
  }
  const { channels, selected } = applyUvChannelEdit(basis, edit, (_, point) => importedUvOwnsVertex(mesh, importedUvPointIndex(point)))
  return { instance: putUvChannels(instance, inventory, owner, meshId, channels), selected }
}

/** Install a projected corner patch. Unselected corners keep both their
 * explicit values and original shared-vertex mappings. */
export function projectImportedUv(instance: ModelContentInstance, inventory: ModelInventory, owner: string, meshId: string,
  channelId: string, projected: Readonly<Record<string, UvPoint>>, cuts: readonly string[] = [], pins?: Readonly<Record<string, UvPin>>,
  join?: UvCornerJoin, options?: UvCornerWriteOptions): ModelContentInstance {
  const mesh = editableUvMesh(instance, inventory, owner, meshId)
  const channels = importedUvChannels(mesh, instance.meshUvs?.[owner]?.[meshId])
  if (!channels.some(channel => channel.id === channelId)) throw new Error('The UV channel no longer exists.')
  return putUvChannels(instance, inventory, owner, meshId, channels.map(channel => {
    if (channel.id !== channelId) return channel
    const edges = patchUvEdges(patchUvEdges(channel, 'cut', cuts), 'close', join?.closeEdges ?? [])
    const patched = options?.points ? editImportedUvPointCoordinates(edges, mesh, options.points)
      : patchImportedCornerPoints(edges, projected, join, options?.detach)
    return patchUvWinding({ ...patched, ...(pins && { pins }), ...(options?.packing && { packing: options.packing }) }, options?.winding)
  }))
}

/** Apply canonical point coordinates without changing imported corner
 * ownership. The renderer and atlas resolve aliases against the same root. */
function editImportedUvPointCoordinates(channel: ImportedUvChannel, mesh: ImportedUvMesh,
  coordinates: Readonly<Record<string, UvPoint>>): ImportedUvChannel {
  const points = { ...channel.points }, corners = { ...channel.corners }
  for (const [id, uv] of Object.entries(coordinates)) {
    if (importedUvOwnsVertex(mesh, importedUvPointIndex(id))) points[id] = uv
    else if (Object.hasOwn(corners, id)) corners[id] = uv
    else throw new Error(`The UV point ${id} no longer exists.`)
  }
  return { ...channel, points, corners }
}

/** Author channel-local seam or cut metadata. A cut also takes ownership of
 * the chosen corner samples so later point edits can move the two sides apart. */
export function editImportedUvEdges(instance: ModelContentInstance, inventory: ModelInventory, owner: string, meshId: string,
  channelId: string, operation: UvEdgeEdit, edges: readonly string[], corners: Readonly<Record<string, UvPoint>>): ModelContentInstance {
  const mesh = editableUvMesh(instance, inventory, owner, meshId)
  const channels = importedUvChannels(mesh, instance.meshUvs?.[owner]?.[meshId])
  const channel = channels.find(item => item.id === channelId)
  if (!channel) throw new Error('The UV channel no longer exists.')
  const next = patchUvEdges(channel, operation, edges)
  if (next === channel) return instance
  const patched = operation === 'cut' ? patchImportedCornerPoints(next, corners, undefined, true) : next
  return putUvChannels(instance, inventory, owner, meshId, channels.map(item => item === channel ? patched : item))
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
