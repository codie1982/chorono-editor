import { evaluatePolyObject } from '../modeling/poly/evaluatePolyObject'
import type { Asset } from '../../asset/types'
import type { ModelInventory } from '../content/types'
import { MATERIAL_TEXTURE_PORTS, type MaterialTexturePortId } from '../material/materialGraph'
import type { Model3DData } from '../types'
import { importedUvChannels } from '../uv/importedUvChannels'
import type { ModelUvChannel, UvPoint } from '../uv/modelUvChannels'
import { DEFAULT_PRIMITIVE_UV_ID } from '../uv/primitiveUvChannels'
import { validUvResolution } from '../uv/uvMetricSpace'
import { modelUvTextureAssetIds, remapModelUvTextureImages } from '../uv/uvTextureAssets'
import { BASE_UV_TILE } from '../uv/uvTiles'
import { assertTextureBrushPresets, type TextureBrushPreset } from './textureBrushPresets'
import { assertMeshBakeRecords, type AoBakeRecord, type MeshBakeRecord, type NormalBakeRecord } from './bake/meshBakeRecords'
import { assertReprojectionRecords, type TextureReprojectionRecord } from './reproject/reprojectionRecords'
import { assertTextureLayers, type TextureLayer } from './textureLayerSource'

/** Stable assignment addresses, independent of a material's display name.
 * Imported addresses belong to a single decoded model revision. */
export type ModelTextureAssignment = {
  kind: 'primitive'; objectId: string; slotId: string
} | {
  kind: 'imported'; instanceId: string; revision: string; nodeId: string; meshId: string; slotId: string
}

/** Editable texture inputs on one material assignment. UV coordinates stay
 * with their mesh. Source images are project asset IDs, never native handles
 * or image bytes within the 3D source. */
export interface ModelTextureSet {
  readonly id: string
  readonly assignment: ModelTextureAssignment
  readonly uvChannelId: string
  readonly resolution: UvPoint
  /** Explicit model-bound editable image for Base Color tile 1001. */
  readonly baseColorDocument?: string
  /** Explicit assignment-local static image for Base Color tile 1001. */
  readonly baseColorAsset?: string
  /** Base Color reaches the material through an Image Texture graph node. */
  readonly baseColorFromGraph?: true
  readonly images: Readonly<Partial<Record<MaterialTexturePortId, string>>>
  readonly reprojections?: readonly TextureReprojectionRecord[]
  readonly aoBakes?: readonly AoBakeRecord[]
  readonly normalBakes?: readonly NormalBakeRecord[]
  readonly layers?: readonly TextureLayer[]
  readonly brushPresets?: readonly TextureBrushPreset[]
}

export interface ModelTextureSets {
  readonly version: 1
  readonly sets: readonly ModelTextureSet[]
}

/** Share the selected UV channel's UDIM definitions with paint and graph
 * consumers. Tile 1001 uses the Texture Set's explicit resolution. */
export function modelTextureTileSizes(set: ModelTextureSet, channel?: ModelUvChannel): Readonly<Record<number, UvPoint>> {
  return { ...channel?.packing?.tiles, [BASE_UV_TILE]: set.resolution }
}

/** Identify one assignment without conflating shared material users. */
export function textureAssignmentKey(target: ModelTextureAssignment): string {
  return target.kind === 'primitive' ? JSON.stringify([target.kind, target.objectId, target.slotId])
    : JSON.stringify([target.kind, target.instanceId, target.revision, target.nodeId, target.meshId, target.slotId])
}

/** Find the optional source for one selected material assignment. */
export function modelTextureSet(data: Model3DData, target: ModelTextureAssignment): ModelTextureSet | undefined {
  const key = textureAssignmentKey(target)
  return data.textureSets?.sets.find(set => textureAssignmentKey(set.assignment) === key)
}

/** True if the assignment has saved mesh maps in any supported channel. */
export function hasModelMeshBakes(set?: ModelTextureSet): boolean {
  return !!(set?.normalBakes?.length || set?.aoBakes?.length)
}

/** Return unique referenced project image IDs for indexing and media demand.
 * Model import IDs are deliberately kept in the existing mesh inventory API. */
export function modelTextureAssetIds(data?: Model3DData, includeUvTextures = true): string[] {
  const ids = includeUvTextures ? modelUvTextureAssetIds(data) : new Set<string>()
  for (const set of data?.textureSets?.sets ?? []) {
    for (const id of Object.values(set.images)) ids.add(id)
    if (set.baseColorDocument) ids.add(set.baseColorDocument)
    if (set.baseColorAsset) ids.add(set.baseColorAsset)
    for (const bake of set.normalBakes ?? []) ids.add(bake.assetId)
    for (const bake of set.aoBakes ?? []) ids.add(bake.assetId)
    for (const record of set.reprojections ?? []) ids.add(record.assetId)
  }
  return Array.from(ids)
}

/** Remap linked project images when a composition import assigns new asset
 * IDs. Preserve assignment and Texture Set identities. */
export function remapModelTextureImages(data: Model3DData, ids: ReadonlyMap<string, string>): Model3DData {
  const mappedUv = remapModelUvTextureImages(data, ids)
  const source = data.textureSets
  if (!source || !modelTextureAssetIds(data, false).some(id => ids.has(id))) return mappedUv
  const remap = <T extends MeshBakeRecord | TextureReprojectionRecord>(record: T): T => ({ ...record, assetId: ids.get(record.assetId) ?? record.assetId })
  return { ...mappedUv, textureSets: { ...source, sets: source.sets.map(set => ({
    ...set, ...(set.baseColorDocument && { baseColorDocument: ids.get(set.baseColorDocument) ?? set.baseColorDocument }),
    ...(set.baseColorAsset && { baseColorAsset: ids.get(set.baseColorAsset) ?? set.baseColorAsset }),
    ...(set.normalBakes && { normalBakes: set.normalBakes.map(remap) }),
    ...(set.reprojections && { reprojections: set.reprojections.map(remap) }),
    ...(set.aoBakes && { aoBakes: set.aoBakes.map(remap) }),
    images: Object.fromEntries(Object.entries(set.images).map(([port, id]) => [port, ids.get(id) ?? id])),
  })) } }
}

/** Require Texture Set references to resolve to original project images. */
export function assertModelTextureImages(data: Model3DData | undefined, assets: readonly Asset[]): void {
  const ids = modelTextureAssetIds(data)
  if (!ids.length) return
  const images = new Set(assets.filter(asset => asset.type === 'image').map(asset => asset.id))
  if (ids.some(id => !images.has(id)))
    throw new Error('A model texture refers to a missing project image.')
  for (const set of data?.textureSets?.sets ?? []) {
    const image = explicitModelBaseColorImage(set)
    if (!image) continue
    const asset = assets.find(value => value.id === image)
    if (set.baseColorDocument && asset?.editableImage?.frames?.length !== 1)
      throw new Error('A Base Color document must refer to an editable single-frame image.')
    if (set.baseColorAsset && asset?.editableImage && asset.editableImage.frames.length !== 1)
      throw new Error('A Base Color image must be static.')
  }
}

/** Write or remove one set without changing materials or mesh UV data. Only
 * one set per assignment is admitted by the current source profile. */
export function writeModelTextureSet(data: Model3DData, target: ModelTextureAssignment, next?: ModelTextureSet): Model3DData {
  const targetKey = textureAssignmentKey(target), sets = data.textureSets?.sets ?? []
  if (next && textureAssignmentKey(next.assignment) !== targetKey) throw new Error('A Texture Set cannot write another assignment.')
  const exists = sets.findIndex(set => textureAssignmentKey(set.assignment) === targetKey)
  const updated = exists < 0 ? next ? [...sets, next] : sets
    : sets.flatMap((set, index) => index === exists ? next ?? [] : set)
  const result = { ...data, textureSets: updated.length ? { version: 1 as const, sets: updated } : undefined }
  assertModelTextureSets(result)
  return result
}

/** A removed mesh or slot removes its own Texture Set with that edit. UV
 * edits, material changes and other assignments leave existing sets intact. */
export function retainModelTextureSets(data: Model3DData): Model3DData {
  const source = data.textureSets
  if (!source) return data
  const sets = source.sets.filter(set => hasTextureAssignment(data, set.assignment))
  return sets.length === source.sets.length ? data : { ...data, textureSets: sets.length ? { ...source, sets } : undefined }
}

/** Validate portable data before accepting a draft or opening JSON. Decoded
 * mesh, imported slot and channel references have a second inventory check. */
export function assertModelTextureSets(data: Model3DData): void {
  const source = data.textureSets
  if (source === undefined) return
  if (!source || source.version !== 1 || !Array.isArray(source.sets) || source.sets.length > 256)
    throw new Error('Invalid Texture Set source.')
  const assignments = new Set<string>(), ids = new Set<string>()
  for (const set of source.sets as readonly ModelTextureSet[]) {
    if (!set || typeof set.id !== 'string' || !/^texture_[a-z0-9]{1,48}$/.test(set.id) || ids.has(set.id)
      || !validUvResolution(set.resolution) || typeof set.uvChannelId !== 'string' || !/^uv_[a-zA-Z0-9_]{1,60}$/.test(set.uvChannelId)
      || !set.images || typeof set.images !== 'object' || Array.isArray(set.images)
      || !set.assignment || !hasTextureAssignment(data, set.assignment))
      throw new Error('Invalid Texture Set identity or assignment.')
    const key = textureAssignmentKey(set.assignment)
    if (assignments.has(key)) throw new Error('A material assignment already has a Texture Set.')
    if (Object.entries(set.images).some(([port, image]) => !MATERIAL_TEXTURE_PORTS.some(({ id }) => port === id)
      || typeof image !== 'string' || !image || image.length > 160))
      throw new Error('Texture Set images require a typed channel and stable project image ID.')
    if (set.assignment.kind === 'primitive') {
      const objectId = set.assignment.objectId
      const object = data.modeling?.objects.find(value => value.id === objectId)!
      const valid = (object.editPoly || object.modifierStack) ? evaluatePolyObject(object).uv.channels.some(channel => channel.id === set.uvChannelId)
        : object.uv ? object.uv.channels.some(channel => channel.id === set.uvChannelId) : set.uvChannelId === DEFAULT_PRIMITIVE_UV_ID
      if (!valid) throw new Error('The Texture Set UV channel is missing from its primitive.')
    }
    if (set.baseColorFromGraph !== undefined && set.baseColorFromGraph !== true
      || set.baseColorDocument !== undefined && set.baseColorAsset !== undefined
      || [set.baseColorDocument, set.baseColorAsset].some(id => id !== undefined && (typeof id !== 'string' || !id || id.length > 160)))
      throw new Error('Invalid model Base Color source reference.')
    assertMeshBakeRecords(set.normalBakes, 'normal')
    assertMeshBakeRecords(set.aoBakes, 'ao')
    assertReprojectionRecords(set.reprojections)
    assertTextureLayers(set.layers)
    assertTextureBrushPresets(set.brushPresets)
    ids.add(set.id)
    assignments.add(key)
  }
}

/** Check source-scoped identity before native decoding. This also detects
 * slots dropped by a native material edit so their set can be pruned. */
function hasTextureAssignment(data: Model3DData, target: ModelTextureAssignment): boolean {
  if (target.kind === 'primitive') {
    const object = data.modeling?.objects.find(value => value.id === target.objectId)
    return !!object && !object.referenceOf && typeof target.slotId === 'string' && (target.slotId === 'base' || Object.hasOwn(object.materialSlots ?? {}, target.slotId))
  }
  if (target.kind !== 'imported' || typeof target.instanceId !== 'string' || typeof target.nodeId !== 'string'
    || typeof target.meshId !== 'string' || !/^g[0-9]+$/.test(target.meshId)
    || typeof target.slotId !== 'string' || !/^p[0-9]+$/.test(target.slotId)) return false
  const instance = data.content?.instances[target.instanceId]
  return !!instance && instance.revision === target.revision && Object.hasOwn(instance.nodes, target.nodeId)
}

/** Check an imported set against the exact mesh inventory before Apply.
 * The assignment and edit UV are independent of the current material source. */
export function assertTextureSetInventory(data: Model3DData, set: ModelTextureSet, inventory: ModelInventory): void {
  const target = set.assignment
  if (target.kind !== 'imported') return
  const instance = data.content?.instances[target.instanceId]
  const slot = inventory.materialSlots?.[target.nodeId]?.find(value => value.id === target.slotId)
  const mesh = inventory.uvMeshes?.[target.nodeId]?.find(value => value.id === target.meshId)
  if (inventory.revision !== target.revision || slot?.meshId !== target.meshId || !mesh
    || !importedUvChannels(mesh, instance?.meshUvs?.[target.nodeId]?.[mesh.id]).some(channel => channel.id === set.uvChannelId))
    throw new Error('The Texture Set mesh, material slot or UV channel is unavailable in this model revision.')
}


/** Resolve an assignment-local Base Color override. Legacy Layer Stack
 * inputs still enter through their authored material graph connection. */
export function explicitModelBaseColorImage(set?: ModelTextureSet): string | undefined {
  return set?.baseColorDocument ?? set?.baseColorAsset
}

/** Resolve the assignment image before a legacy Layer Stack map link. */
export function modelTextureInputImage(set: ModelTextureSet, port: MaterialTexturePortId): string | undefined {
  return port === 'map' ? explicitModelBaseColorImage(set) ?? set.images.map : set.images[port]
}

/** Replace one base-tile assignment image using the exact PBR port. */
export function withModelTextureInputImage(set: ModelTextureSet, port: MaterialTexturePortId,
  image?: Pick<Asset, 'id' | 'type' | 'editableImage'>): ModelTextureSet {
  if (port === 'map') return withModelBaseColorImage(set, image)
  if (image && (image.type !== 'image' || image.editableImage && image.editableImage.frames.length !== 1))
    throw new Error('Choose a static image for the material input.')
  const images = { ...set.images }
  if (image) images[port] = image.id
  else delete images[port]
  return { ...set, images, reprojections: set.reprojections?.filter(record => record.port !== port) }
}

/** Replace an exact assignment's Base Color independently of other PBR ports.
 * Published image documents arm the re-edit path; static images remain
 * original shared project assets. A previous map reprojection is stale. */
export function withModelBaseColorImage(set: ModelTextureSet, image?: Pick<Asset, 'id' | 'type' | 'editableImage'>): ModelTextureSet {
  if (image && (image.type !== 'image' || image.editableImage && image.editableImage.frames.length !== 1))
    throw new Error('Choose a static image for Base Color.')
  const document = image?.editableImage ? image.id : undefined
  const asset = image && !document ? image.id : undefined
  if (!set.images.map && set.baseColorDocument === document && set.baseColorAsset === asset) return set
  const images = { ...set.images }
  delete images.map
  return { ...set, images, baseColorDocument: document, baseColorAsset: asset,
    reprojections: set.reprojections?.filter(record => record.port !== 'map') }
}
