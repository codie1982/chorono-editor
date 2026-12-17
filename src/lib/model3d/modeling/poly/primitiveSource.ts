import { primitiveReferenceRemovalReason, resolvePrimitiveReference } from './primitiveReference'
import { evaluatePolyObject } from './evaluatePolyObject'
import { primitiveMeshSnapshot } from './meshSnapshot'
import { assertPrimitiveSegments, hasCustomPrimitiveSegments, type PrimitiveSegmentValues } from './primitiveSegments'
import type { EditPolySource } from './editPolySource'
import type { PolyModifierStackSource } from '../stack/polyStackSource'
import { editableMeshSnapshot, type EditableMeshSource } from './editableMesh'
import { assertNativeSkinStack } from '../organic/nativeSkinStack'
import { assertPrimitiveUvSource, type PrimitiveUvSource } from '../../uv/primitiveUvChannels'
import type { Model3DData } from '../../types'
import type { ModelInventory, ModelVector } from '../../content/types'
import { withModelContent } from '../../content/modelContent'
import { measureJson } from '../../../format/json'
import { modelMeasurement } from '../../measurement/modelMeasurement'
import { primitiveSurfaceDefaults, validPbrSurface, type PbrSurfaceOptions } from '../../material/pbrSurface'
import { primitiveMaterialAssetId, primitiveMaterialSlotId, validPrimitiveFaceId, type PrimitiveMaterialAsset } from './primitiveMaterialSlots'

export type PrimitiveKind = 'box' | 'sphere' | 'cylinder' | 'cone' | 'plane'
/** Parametric source in local metres. New multi-axis sampling uses segments;
 * radialSegments is the retained v5/v6 radial-only profile with v1 topology.
 * Source validation rejects mixed profiles before mesh allocation. */
export type PrimitiveGeometry = (
  | { kind: 'box'; width: number; height: number; depth: number }
  | { kind: 'plane'; width: number; depth: number }
  | { kind: 'sphere'; radius: number; radialSegments?: number }
  | { kind: 'cylinder' | 'cone'; radius: number; height: number; radialSegments?: number }
) & { segments?: PrimitiveSegmentValues }

/** Portable polygon primitive owned by one 3D scene. Geometry parameters and
 * placement use metres; rotation uses degrees in Y-up XYZ space.
 * Runtime Three objects and generated vertex buffers never enter this record. */
export interface PrimitiveObject {
  id: string
  name: string
  /** Absent in older v4 scenes; visible by default. */
  visible?: boolean
  /** Editor selection lock and independent output visibility. */
  frozen?: boolean
  renderable?: boolean
  /** Other native object whose mesh, UVs and materials this occurrence inherits. */
  referenceOf?: string
  /** Authoritative source after explicit Convert. */
  editableMesh?: EditableMeshSource
  /** Ordered M48 operations evaluated over the retained primitive/editable base. */
  editPoly?: EditPolySource
  /** General object-local stack; absent on unchanged Q1-C records. */
  modifierStack?: PolyModifierStackSource
  /** Original generator parameters remain as conversion provenance. */
  geometry: PrimitiveGeometry
  position: ModelVector
  rotation: ModelVector
  scale: number
  color: string
  /** Optional PBR controls. Existing color-only v4 objects use renderer defaults. */
  material?: PbrSurfaceOptions & { roughness?: number; metalness?: number; opacity?: number }
  /** Bind each local slot to a scene-owned PBR material. Base is optional. */
  materialSlots?: Record<string, string>
  /** Logical face ID to local slot key. Missing faces use base. */
  faceSlots?: Record<string, string>
  /** Mesh-local UV data promoted on the first authored channel edit. */
  uv?: PrimitiveUvSource
  /** Saved Skin recipe shared by the Animation inspector and renderer. */
}

/** Modeling v1 retains parametric primitives. V2 adds an optional editable
 * base per object and requires outer source v5. Existing v4 files stay v1
 * until an explicit Convert command. Materials keep their existing ownership. */
export interface ModelModelingSource {
  version: 1 | 2
  objects: PrimitiveObject[]
  materials?: Record<string, PrimitiveMaterialAsset>
}

export const MAX_PRIMITIVE_OBJECTS = 16
export const PRIMITIVE_SELECTION_INSTANCE = '@primitive'

const finite = (value: unknown, low: number, high: number): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= low && value <= high
const only = (value: object, keys: readonly string[]): boolean => Object.keys(value).every(key => keys.includes(key))
const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value)
const surfaceFields = ['roughness', 'metalness', 'opacity', 'emissiveColor', 'emissiveIntensity', 'alphaMode', 'alphaCutoff',
  'doubleSided', 'normalStrength', 'aoStrength', 'specular', 'stack', 'graph', 'toon']
const vector = (value: ModelVector): boolean => !!value && only(value, ['x', 'y', 'z'])
  && ['x', 'y', 'z'].every(axis => finite(value[axis as keyof ModelVector], -1e5, 1e5))

/** Validate bounded, serializable primitive source at commit/load. Unknown
 * fields cannot become executable geometry; invalid dimensions fail before GPU
 * allocation. IDs are unique and stable across reorder, clone and Undo. */
export function assertModelingSource(source: ModelModelingSource): void {
  if (!source || ![1, 2].includes(source.version) || !only(source, ['version', 'objects', 'materials']) || !Array.isArray(source.objects) || source.objects.length > MAX_PRIMITIVE_OBJECTS) throw new Error('Invalid 3D modeling source.')
  const hasUv = source.objects.some(object => object?.uv !== undefined || object?.editableMesh !== undefined || object?.editPoly !== undefined || object?.modifierStack !== undefined)
  const limit = hasUv ? 8 * 1024 * 1024 : source.materials ? 512 * 1024 : 64 * 1024
  measureJson(source, { maxBytes: limit, maxChars: limit, maxNodes: hasUv ? 800_000 : source.materials ? 24_000 : 2000 })
  assertPrimitiveMaterials(source.materials)
  const ids = new Set<string>()
  for (const object of source.objects) {
    if (!object || !only(object, ['id', 'name', 'visible', 'frozen', 'renderable', 'geometry', 'position', 'rotation', 'scale', 'color', 'material', 'materialSlots', 'faceSlots', 'uv', 'editableMesh', 'editPoly', 'modifierStack', 'referenceOf'])
      || !/^[a-zA-Z][a-zA-Z0-9_]{0,79}$/.test(object.id) || ids.has(object.id)
      || object.visible !== undefined && typeof object.visible !== 'boolean'
      || object.frozen !== undefined && typeof object.frozen !== 'boolean'
      || object.renderable !== undefined && typeof object.renderable !== 'boolean'
      || typeof object.name !== 'string' || !object.name.trim() || object.name.length > 80
      || !/^#[0-9a-f]{6}$/i.test(object.color) || !finite(object.scale, .001, 1000)
      || !vector(object.position) || !vector(object.rotation)) throw new Error('Invalid 3D primitive identity or placement.')
    if (object.material && (!only(object.material, surfaceFields)
      || !validPbrSurface({ ...primitiveSurfaceDefaults, ...object.material, color: object.color }))) throw new Error('Invalid 3D primitive material.')
    const geometry = object.geometry
    if (!geometry || !['box', 'sphere', 'cylinder', 'cone', 'plane'].includes(geometry.kind)) throw new Error('Unknown 3D primitive geometry.')
    if (geometry.kind === 'box' ? !only(geometry, ['kind', 'width', 'height', 'depth', 'segments']) || !finite(geometry.width, .001, 1000) || !finite(geometry.height, .001, 1000) || !finite(geometry.depth, .001, 1000)
      : geometry.kind === 'plane' ? !only(geometry, ['kind', 'width', 'depth', 'segments']) || !finite(geometry.width, .001, 1000) || !finite(geometry.depth, .001, 1000)
      : geometry.kind === 'sphere' ? !only(geometry, ['kind', 'radius', 'segments', 'radialSegments']) || !finite(geometry.radius, .001, 500)
      : !only(geometry, ['kind', 'radius', 'height', 'segments', 'radialSegments']) || !finite(geometry.radius, .001, 500) || !finite(geometry.height, .001, 1000)) throw new Error('Invalid 3D primitive dimensions.')
    assertPrimitiveSegments(geometry)
    if ('radialSegments' in geometry && geometry.radialSegments !== undefined && source.version !== 2)
      throw new Error('Legacy radial segments require modeling source version 2.')
    if ((object.editableMesh !== undefined || object.editPoly !== undefined) && source.version !== 2) throw new Error('Editable mesh requires modeling source version 2.')
    const mesh = object.editableMesh !== undefined ? editableMeshSnapshot(object.editableMesh) : undefined
    if (object.uv !== undefined) assertPrimitiveUvSource(object.uv, mesh ?? (hasCustomPrimitiveSegments(geometry) ? primitiveMeshSnapshot(geometry) : geometry.kind))
    if (source.version === 1 && object.modifierStack !== undefined) assertNativeSkinStack(object.modifierStack)
    assertPrimitiveSlots(object, source.materials)
    if (object.editPoly !== undefined || object.modifierStack !== undefined) { evaluatePolyObject(object); evaluatePolyObject(object, undefined, 'render') }
    ids.add(object.id)
  }
  for (const object of source.objects) {
    if (object.referenceOf === undefined) continue
    if (source.version !== 2 || typeof object.referenceOf !== 'string' || object.editableMesh !== undefined
      || object.editPoly !== undefined || object.modifierStack !== undefined || object.uv !== undefined
      || object.material !== undefined || object.materialSlots !== undefined || object.faceSlots !== undefined)
      throw new Error('Reference clones inherit geometry, UVs and materials from their source.')
    resolvePrimitiveReference(object, source.objects)
  }
}

/** Validate scene-owned PBR records before they can be bound or rendered. */
function assertPrimitiveMaterials(materials?: ModelModelingSource['materials']): void {
  if (materials === undefined) return
  if (!record(materials) || Object.keys(materials).length > 64) throw new Error('A 3D scene supports at most 64 modeling materials.')
  const fields = [...surfaceFields, 'color']
  for (const [id, material] of Object.entries(materials)) if (!primitiveMaterialAssetId.test(id) || !material
    || !only(material, ['name', 'surface', 'copiedFrom']) || typeof material.name !== 'string' || !material.name.trim() || material.name.length > 120
    || material.copiedFrom !== undefined && (typeof material.copiedFrom !== 'string' || material.copiedFrom.length > 200)
    || !material.surface || !only(material.surface, fields) || !validPbrSurface(material.surface)) throw new Error('Invalid modeling material.')
}

/** Check every slot and face ID against the owning primitive generator and catalog. */
function assertPrimitiveSlots(object: PrimitiveObject, materials?: ModelModelingSource['materials']): void {
  const { materialSlots, faceSlots } = object
  if (materialSlots !== undefined && (!record(materialSlots) || Object.keys(materialSlots).length > 32))
    throw new Error('A primitive supports at most 32 material slots.')
  for (const [slot, id] of Object.entries(materialSlots ?? {}))
    if (!primitiveMaterialSlotId.test(slot) || typeof id !== 'string' || !primitiveMaterialAssetId.test(id) || !materials?.[id])
      throw new Error('A primitive material slot refers to a missing material.')
  if (faceSlots !== undefined && !record(faceSlots)) throw new Error('Invalid primitive face assignments.')
  for (const [face, slot] of Object.entries(faceSlots ?? {}))
    if (!validPrimitiveFaceId({ ...object, editPoly: undefined, modifierStack: undefined }, face) || typeof slot !== 'string' || slot === 'base' || !materialSlots?.[slot])
      throw new Error('A face assignment refers to a missing face or material slot.')
}

/** Detached primitive defaults; callers provide the stable ID. */
export function newPrimitive(kind: PrimitiveKind, id: string): PrimitiveObject {
  const geometry: PrimitiveGeometry = kind === 'box' ? { kind, width: 1, height: 1, depth: 1 }
    : kind === 'plane' ? { kind, width: 1, depth: 1 }
    : kind === 'sphere' ? { kind, radius: .5 } : { kind, radius: .5, height: 1 }
  return { id, name: kind[0].toUpperCase() + kind.slice(1), visible: true, geometry,
    position: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0 }, scale: 1, color: '#8aa9d6' }
}

/** Append one primitive without changing existing content or clips. An
 * already promoted scene needs no decoded inventory. Legacy imports require
 * the same revision-bound inventory used by Modeling before promotion. */
export function addPrimitive(data: Model3DData, inventory: ModelInventory | undefined, kind: PrimitiveKind, id: string): Model3DData {
  if (!data.content && !inventory) throw new Error('Prepare the legacy model in the 3D editor before adding a primitive.')
  const base = data.content ? data : withModelContent(data, inventory!)
  const modeling = base.modeling ?? { version: 1 as const, objects: [] }
  if (modeling.objects.length + (base.shapes?.objects.length ?? 0) >= MAX_PRIMITIVE_OBJECTS) throw new Error(`A 3D scene supports at most ${MAX_PRIMITIVE_OBJECTS} primitives.`)
  if (modeling.objects.some(object => object.id === id) || base.shapes?.objects.some(object => object.id === id)) throw new Error('3D primitive ID already exists.')
  return { ...base, version: base.version >= 5 ? base.version : 4, measurement: modelMeasurement(base), modeling: { ...modeling, objects: [...modeling.objects, newPrimitive(kind, id)] } }
}

/** Remove only the selected authored primitive. Existing imported instances
 * and other primitives retain their IDs and ordering for local/main Undo. */
export function removePrimitive(data: Model3DData, id: string): Model3DData {
  if (!data.modeling?.objects.some(object => object.id === id)) return data
  const reason = primitiveReferenceRemovalReason(data.modeling.objects, new Set([id]))
  if (reason) throw new Error(reason)
  return { ...data, modeling: { ...data.modeling, objects: data.modeling.objects.filter(object => object.id !== id) } }
}

/** Replace one primitive after a typed property edit; unknown IDs fail rather
 * than writing a detached object. The caller validates the complete source. */
export function updatePrimitive(data: Model3DData, id: string, update: (object: PrimitiveObject) => PrimitiveObject): Model3DData {
  if (!data.modeling?.objects.some(object => object.id === id)) throw new Error('3D primitive no longer exists.')
  return { ...data, modeling: { ...data.modeling, objects: data.modeling.objects.map(object => object.id === id ? update(object) : object) } }
}
