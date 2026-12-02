import { Matrix3, Vector3 } from 'three'
import type { Model3DData } from '../../types'
import { hashCanonicalRecords } from '../../../hash/CanonicalRecordHash'
import { parseTrackTarget } from '../../../timeline/TrackTargetParser'
import { remapPrimitiveChannel } from '../../animation/modelPrimitiveChannels'
import { assertPrimitiveUvSource } from '../../uv/primitiveUvValidation'
import { uvPackingFaces } from '../../uv/pack/uvPackingSource'
import { primitiveSlotSurface, type PrimitiveMaterialAsset } from '../poly/primitiveMaterialSlots'
import { meshElements, type MeshSnapshot } from '../poly/meshSnapshot'
import { meshConnectivity } from '../poly/meshConnectivity'
import { meshSnapshotToEditableSource } from '../poly/editableMeshSource'
import { evaluatePolyObject } from '../poly/evaluatePolyObject'
import { retainPolyUvCorners } from '../poly/retainPolyUvCorners'
import { MAX_PRIMITIVE_OBJECTS, type ModelModelingSource, type PrimitiveObject } from '../poly/primitiveSource'
import type { PolyStage } from '../stack/polyStackSource'
import { polyModifierRecords } from '../stack/polyStackSource'
import { generatedPolyIds } from '../stack/generatedPolyIds'
import { modelPlacementMatrix } from './modelPlacementMatrix'
import { mergeAttachedUv } from './meshTransferUv'

/** Report portable owners that would otherwise dangle or change appearance
 * when a mesh is converted or consumed. Static stack output may be baked;
 * driven, bound, rigged, reference, or split-resolution inputs require
 * resolving their external ownership with the corresponding editor first. */
export function meshTransferReason(data: Model3DData, object: PrimitiveObject): string | undefined {
  if (object.visible === false || object.frozen || object.referenceOf) return 'Choose a visible, unlocked native mesh.'
  if (data.modeling?.objects.some(candidate => candidate.referenceOf === object.id))
    return 'Resolve reference clones before transferring their source.'
  const remap = { [object.id]: 'transfer_probe' }, owns = (path: string) => remapPrimitiveChannel(path, remap) !== path
  if (data.animation?.clips.some(clip => clip.tracks.some(track => owns(parseTrackTarget(track.target)?.propertyPath ?? '')))
    || Object.values(data.content?.parameters ?? {}).some(param => owns(param.target)))
    return 'Bake the mesh’s animated or driven channels before transferring it.'
  if (data.textureSets?.sets.some(set => set.assignment.kind === 'primitive' && set.assignment.objectId === object.id))
    return 'Resolve the mesh’s texture-set assignments before transferring it.'
  if (data.simulation?.systems.some(system => system.source.colliders.some(binding => binding.objectId === object.id)
    || Object.values(system.emitterBindings ?? {}).some(binding => binding.objectId === object.id)))
    return 'Remove simulation bindings before transferring the mesh.'
  if (polyModifierRecords(object).some(record => record.type === 'skin' || record.enabled && record.type === 'subdivision'
    && record.settings.renderLevels !== undefined && record.settings.renderLevels !== record.settings.levels))
    return 'Bake skin or equalize viewport and render subdivision levels before transfer.'
  if (evaluatePolyObject(object).uv.channels.some(channel => uvPackingFaces(channel.packing).length))
    return 'Remove UV packing constraints before transferring elements.'
}

/** Return the union of the whole logical islands containing given face IDs. */
export function detachedElementFaces(mesh: MeshSnapshot, faceIds: readonly string[]): ReadonlySet<string> | undefined {
  const seeds = new Set(faceIds), faces = new Set(meshElements(mesh).flatMap(island => island.some(face => seeds.has(face)) ? island : []))
  if (faces.size && faces.size < mesh.faces.length && faceIds.every(id => faces.has(id))) return faces
}

/** O01 split whole selected islands into a new, independent native object.
 * Both outputs are immutable local-metre snapshots, under identical TRS.
 * Materials/UV IDs survive, pins and flags go with their owning corners/edges.
 * The source stack is baked explicitly by the operation and restored by Undo. */
export function detachMeshElements(data: Model3DData, targetId: string, faceIds: readonly string[], id: string): Model3DData {
  const object = transferTarget(data, targetId), input = evaluatePolyObject(object)
  const selected = detachedElementFaces(input.mesh, faceIds)
  if (!selected) throw new Error('Detach requires at least one selected element and one element remaining on the source.')
  const existing = [...data.modeling!.objects, ...(data.shapes?.objects ?? [])]
  if (existing.length >= MAX_PRIMITIVE_OBJECTS) throw new Error('Detach exceeds the 16-object budget.')
  if (!/^[a-zA-Z][a-zA-Z0-9_]{0,79}$/.test(id) || existing.some(item => item.id === id)) throw new Error('The new mesh ID is unavailable.')
  const part = (take: boolean) => bakedObject(object, subset(input, selected, take))
  const detached = { ...part(true), id, name: `${object.name.slice(0, 71)} Element` }
  return modelWithObjects(data, [...data.modeling!.objects.map(item => item === object ? part(false) : item), detached])
}

/** O01 consume a source mesh into a native target as disjoint elements.
 * An explicit target^-1 * source transform preserves world coordinates,
 * with inverse-transpose corner normals. Mesh/UV IDs and material slot
 * collisions are remapped before publication. Both input stacks bake into
 * editable geometry; Undo restores both exact source records. */
export function attachMeshObject(data: Model3DData, targetId: string, sourceId: string, operation: string): Model3DData {
  if (targetId === sourceId) throw new Error('Choose a different mesh to attach.')
  const target = transferTarget(data, targetId), source = transferTarget(data, sourceId)
  if ((target.renderable !== false) !== (source.renderable !== false)) throw new Error('Match both objects’ render visibility before Attach.')
  const left = evaluatePolyObject(target), right = evaluatePolyObject(source)
  const a = left.mesh, b = right.mesh
  const makeIds = (type: string, from: readonly { id: string }[], to: readonly { id: string }[]) =>
    generatedPolyIds('poly-attach-v1', operation, type, from.map(item => item.id), to.map(item => item.id))
  const ids = {
    vertices: makeIds('v', b.vertices, a.vertices), faces: makeIds('f', b.faces, a.faces),
    corners: makeIds('h', b.halfEdges, a.halfEdges), edges: makeIds('e', b.edges, a.edges),
  }
  const transform = modelPlacementMatrix(target).invert().multiply(modelPlacementMatrix(source)), normal = new Matrix3().getNormalMatrix(transform)
  const vertices = b.vertices.map(({ id, position: p }) => {
    const q = new Vector3(p.x, p.y, p.z).applyMatrix4(transform)
    return { id: ids.vertices.get(id)!, position: { x: q.x, y: q.y, z: q.z } }
  })
  const faces = b.faces.map(face => {
    const corners = face.corners.map(corner => {
      const n = new Vector3(corner.normal.x, corner.normal.y, corner.normal.z).applyNormalMatrix(normal)
      return { ...corner, halfEdgeId: ids.corners.get(corner.halfEdgeId)!, vertexId: ids.vertices.get(corner.vertexId)!,
        normal: { x: n.x, y: n.y, z: n.z } }
    })
    return { id: ids.faces.get(face.id)!, outerHalfEdgeId: corners[0].halfEdgeId, corners }
  })
  const edges = b.edges.map(edge => ({ id: ids.edges.get(edge.id)!, vertices: [
    ids.vertices.get(edge.vertices[0])!, ids.vertices.get(edge.vertices[1])!,
  ] as const, halfEdgeIds: [] }))
  const mesh = meshConnectivity([...a.vertices, ...vertices], [...a.faces, ...faces], [...a.edges, ...edges])
  const uv = mergeAttachedUv(left.uv, right.uv, b, ids, operation)
  const { materials, materialSlots, slotMap } = attachMaterialSlots(data.modeling!, target, source, right, operation)
  const faceSlots = { ...left.faceSlots }
  for (const face of b.faces) {
    const slot = slotMap.get(right.faceSlots[face.id] ?? 'base')
    if (slot && slot !== 'base') faceSlots[ids.faces.get(face.id)!] = slot
  }
  const attached = { ...bakedObject(target, { mesh, uv, faceSlots, mask: null }), materialSlots }
  return modelWithObjects(data, data.modeling!.objects.filter(item => item !== source).map(item => item === target ? attached : item), materials)
}

/** Reject unsafe object ownership before allocating topology or material IDs. */
function transferTarget(data: Model3DData, id: string): PrimitiveObject {
  const object = data.modeling?.objects.find(item => item.id === id)
  if (!object) throw new Error('Choose a native mesh in the current scene.')
  const reason = meshTransferReason(data, object)
  if (reason) throw new Error(reason)
  return object
}

/** Split face, corner, edge, UV and material ownership for complete islands. */
function subset(input: PolyStage, selected: ReadonlySet<string>, take: boolean): PolyStage {
  const before = input.mesh, faces = before.faces.filter(face => selected.has(face.id) === take)
  const used = new Set(faces.flatMap(face => face.corners.map(corner => corner.vertexId)))
  const mesh = meshConnectivity(before.vertices.filter(vertex => used.has(vertex.id)), faces, before.edges)
  const cornerIds = new Set(mesh.halfEdges.map(half => half.id))
  const source = { ...input.uv, channels: input.uv.channels.map(channel => ({ ...channel,
    pins: channel.pins && Object.fromEntries(Object.entries(channel.pins).filter(([corner]) => cornerIds.has(corner))),
  })) }
  const uv = retainPolyUvCorners(source, before, mesh)
  const faceSlots = Object.fromEntries(Object.entries(input.faceSlots).filter(([face]) => selected.has(face) === take))
  return { mesh, uv, faceSlots, mask: null }
}

/** Publish an editable base plus evaluated surface attributes with no runtime data. */
function bakedObject(object: PrimitiveObject, stage: PolyStage): PrimitiveObject {
  assertPrimitiveUvSource(stage.uv, stage.mesh)
  return { ...object, editableMesh: meshSnapshotToEditableSource(stage.mesh), editPoly: undefined, modifierStack: undefined,
    uv: stage.uv, faceSlots: { ...stage.faceSlots } }
}

/** Publish the same native source family, promoting legacy geometry to v5. */
function modelWithObjects(data: Model3DData, objects: PrimitiveObject[], materials = data.modeling!.materials): Model3DData {
  return { ...data, version: data.version === 6 ? 6 : 5, modeling: { ...data.modeling!, version: 2, objects, materials } }
}

/** Keep shared PBR assets and capture an independent implicit source surface
 * as an authored asset only when it differs from the target's implicit base. */
function attachMaterialSlots(modeling: ModelModelingSource, target: PrimitiveObject, source: PrimitiveObject,
  input: PolyStage, operation: string) {
  const materials: Record<string, PrimitiveMaterialAsset> = { ...modeling.materials }
  const materialSlots = { ...target.materialSlots }, slotMap = new Map<string, string>()
  const sourceSlots = new Set(input.mesh.faces.map(face => input.faceSlots[face.id] ?? 'base'))
  const defaultSurface = primitiveSlotSurface(modeling, target, 'base')
  for (const slot of Array.from(sourceSlots).sort()) {
    let asset = source.materialSlots?.[slot]
    if (!asset) {
      const surface = primitiveSlotSurface(modeling, source, slot)
      if (JSON.stringify(surface) === JSON.stringify(defaultSurface)) { slotMap.set(slot, 'base'); continue }
      const stem = 'pbr_attach' + hashCanonicalRecords('poly-attach-material-v1', [operation, source.id, slot]).slice(0, 24)
      asset = stem
      for (let i = 1; materials[asset]; i++) asset = `${stem}x${i}`
      materials[asset] = { name: `${source.name} surface`, surface }
    }
    let local = Object.keys(materialSlots).find(id => materialSlots[id] === asset)
    if (!local) {
      let i = 1
      while (materialSlots[`slot_${i}`]) i++
      local = `slot_${i}`
      materialSlots[local] = asset
    }
    slotMap.set(slot, local)
  }
  return { materials, materialSlots, slotMap }
}
