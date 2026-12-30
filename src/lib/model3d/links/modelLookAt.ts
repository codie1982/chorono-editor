import { lookAtWeightPath } from './lookAtWeight'
import { isUnitQuaternion, type UnitQuaternion } from '../../geometry/UnitQuaternion'
import { dependencyOrder } from '../../core/graph/dependencyOrder'
import type { Model3DData } from '../types'
import type { ModelSelection } from '../inspection/types'
import { MODEL_INSTANCE_NODE_ID, modelSelectionKey } from '../inspection/modelSelection'
import { PRIMITIVE_SELECTION_INSTANCE } from '../modeling/poly/primitiveSource'
import { SHAPE_SELECTION_INSTANCE } from '../modeling/creation/nativeShapeSource'
import { SCENE_OBJECT_SELECTION_INSTANCE, updateSceneObject, type ScenePoint } from '../source/modelSceneObjects'

export const LOOK_AT_AXES = ['+Z', '-Z', '+X', '-X', '+Y', '-Y'] as const
export type LookAtAxis = typeof LOOK_AT_AXES[number]
export interface LookAtRef extends ModelSelection { readonly revision?: string }
export interface LookAtSettings {
  readonly limits?: { readonly yaw: number; readonly pitch: number }
  readonly up?: LookAtAxis
  readonly offset?: UnitQuaternion
  readonly weight?: number
}
export interface ModelLookAtLink extends LookAtSettings { readonly source: LookAtRef; readonly target: LookAtRef; readonly axis: LookAtAxis }
export interface ModelLookAtSource { readonly version: 1; readonly links: readonly ModelLookAtLink[] }

/** Resolve authored object identity without allocating renderer objects. Imported
 * addresses bind to the exact inventory revision, including instance pivots. */
function endpoint(data: Model3DData, ref: ModelSelection, parent = false) {
  const { instanceId, nodeId } = ref
  if (typeof instanceId !== 'string' || typeof nodeId !== 'string') return
  if (instanceId === PRIMITIVE_SELECTION_INSTANCE || instanceId === SHAPE_SELECTION_INSTANCE) {
    const object = (instanceId === PRIMITIVE_SELECTION_INSTANCE ? data.modeling : data.shapes)?.objects.find(o => o.id === nodeId)
    return object && { frozen: object.frozen, revision: undefined, canRotate: true }
  }
  if (instanceId === SCENE_OBJECT_SELECTION_INSTANCE) {
    const object = data.sceneObjects?.objects.find(o => o.id === nodeId)
    return object && { frozen: object.frozen, revision: undefined, canRotate: false }
  }
  const instance = data.content?.instances[instanceId]
  if (!instance?.nodes || (nodeId !== MODEL_INSTANCE_NODE_ID && !Object.hasOwn(instance.nodes, nodeId)
    && !(parent && /^n\d+$/.test(nodeId)))) return
  return { frozen: instance.frozen || instance.nodes[nodeId]?.frozen, revision: instance.revision, canRotate: true }
}

/** Reject stale addresses, including rebinding the same node index after reimport. */
function exists(data: Model3DData, ref: LookAtRef, source: boolean, parent = false): boolean {
  const found = ref && endpoint(data, ref, parent)
  return !!found && (!source || found.canRotate) && found.revision === ref.revision
    && Object.keys(ref).every(k => ['instanceId','nodeId','revision'].includes(k))
}

/** Check optional v1 extensions without normalizing malformed project data. */
function validateSettings({ limits, up, offset, weight }: ModelLookAtLink): void {
  if (limits !== undefined && (!limits || Object.keys(limits).length !== 2
    || !Number.isFinite(limits.yaw) || limits.yaw < 0 || limits.yaw > 180
    || !Number.isFinite(limits.pitch) || limits.pitch < 0 || limits.pitch > 90)) throw Error('Invalid Look At yaw or pitch limits.')
  if (up !== undefined && !LOOK_AT_AXES.includes(up)) throw Error('Invalid Look At up vector.')
  if (offset !== undefined && !isUnitQuaternion(offset)) throw Error('Expected a normalized Look At offset.')
  if (weight !== undefined && (!Number.isFinite(weight) || weight < 0 || weight > 1)) throw Error('Look At weight must be between 0 and 1.')
}

/** A read-only parent may be a bone without an authored pose override.
 * Its revision and ID are checked here, its existence against the decoded
 * inventory in checkLookAtHierarchy and again at render time. */
export function pointParents(data: Model3DData): ReadonlyMap<string, LookAtRef> {
  const parents = new Map<string, LookAtRef>()
  for (const point of data.sceneObjects?.objects ?? []) {
    if (point.kind !== 'point' || point.parent === undefined) continue
    if (!exists(data, point.parent, true, true)) throw Error('Invalid Point parent. Detach the Point before removing or replacing its parent.')
    parents.set(point.id, point.parent)
  }
  return parents
}

/** Bind the revision of a parent and write coordinates in its local frame.
 * Callers converting spaces supply the inverse-transformed position. Refuse
 * to reinterpret existing Timeline values or either endpoint of a Wire. */
export function setPointSpace(data: Model3DData, id: string, position: ScenePoint, parent?: LookAtRef): Model3DData {
  const prefix = 'model3d.sceneObjects.objectsById.' + id + '.position.'
  if (data.animation?.clips.some(clip => clip.tracks.some(t => t.target.includes('.' + prefix)))
    || data.wires?.connections.some(w => w.source.startsWith(prefix) || w.target.startsWith(prefix)))
    throw Error('Remove the Point position keys and Wires before changing its space.')
  const info = parent && endpoint(data, parent, true)
  if (parent && (!info?.canRotate || parent.revision !== undefined && parent.revision !== info.revision))
    throw Error('Choose an existing object or joint as the Point parent.')
  const next = updateSceneObject(data, id, point => {
    if (point.kind !== 'point' || point.frozen) throw Error('Choose an unlocked Point helper.')
    const { parent: old, ...base } = point
    return { ...base, position: { ...position }, ...(parent ? { parent: { instanceId: parent.instanceId, nodeId: parent.nodeId,
      ...(info?.revision ? { revision: info.revision } : {}) } } : {}) }
  })
  assertModelLookAt(next)
  return next
}

/** Validate the portable graph without mutating its source. Each pivot can
 * have one driver. Hierarchy dependencies additionally need decoded parents. */
export function assertModelLookAt(data: Model3DData): void {
  const parents = pointParents(data)
  const graph = data.lookAt
  if (graph === undefined) return
  if (graph?.version !== 1 || !Array.isArray(graph.links) || !graph.links.length || graph.links.length > 128
    || Object.keys(graph).some(key => key !== 'version' && key !== 'links')) throw Error('Invalid Look At graph (1–128 links).')
  const sources = new Set<string>(), edges: [string,string][] = []
  for (const link of graph.links) {
    if (!link || !LOOK_AT_AXES.includes(link.axis) || Object.keys(link).some(k => !['source','target','axis','up','limits','weight','offset'].includes(k))
      || !exists(data, link.source, true) || !exists(data, link.target, false)) throw Error('Invalid or missing Look At object or axis.')
    validateSettings(link)
    const source = modelSelectionKey(link.source)
    if (sources.has(source)) throw Error('A Look At source can only have one target.')
    if (link.source.instanceId === link.target.instanceId && link.source.nodeId === MODEL_INSTANCE_NODE_ID)
      throw Error('An assembly cannot follow its own contents.')
    sources.add(source)
    const parent = link.target.instanceId === SCENE_OBJECT_SELECTION_INSTANCE && parents.get(link.target.nodeId)
    if (parent && parent.instanceId === link.source.instanceId && link.source.nodeId === MODEL_INSTANCE_NODE_ID)
      throw Error('An assembly cannot follow a Point parented to itself.')
    edges.push([modelSelectionKey(parent || link.target), source])
  }
  if (dependencyOrder(sources, edges).blocked.size) throw Error('Look At cannot follow itself or create a cycle.')
}

/** Replace the graph immutably. Removing the last link restores legacy absence. */
function replace(data: Model3DData, links: readonly ModelLookAtLink[]): Model3DData {
  const { lookAt, ...base } = data
  if (!links.length) return base
  const next = { ...base, lookAt: { version: 1 as const, links } }
  assertModelLookAt(next)
  return next
}

/** Create or retarget one or more sources atomically. Retain their authored
 * transforms so unlinking immediately restores the animation under the constraint. */
export function linkModelLookAt(data: Model3DData, sources: readonly ModelSelection[], target: ModelSelection, axis: LookAtAxis, settings: LookAtSettings | ((source: ModelSelection) => LookAtSettings) = {}): Model3DData {
  if (!sources.length || sources.length > 128) throw Error('Choose 1–128 Look At sources.')
  const refs = new Set(sources.map(modelSelectionKey))
  const links = (data.lookAt?.links ?? []).filter(l => !refs.has(modelSelectionKey(l.source)))
  const bind = (ref: LookAtRef, source: boolean): LookAtRef => {
    const info = endpoint(data, ref)
    if (!info || (ref.revision !== undefined && ref.revision !== info.revision)) throw Error('Look At object is missing or has changed.')
    if (source && info.frozen) throw Error('Unlock the Look At source first.')
    if (source && !info.canRotate) throw Error('Choose an object with a rotation as the source.')
    return { instanceId: ref.instanceId, nodeId: ref.nodeId, ...(info.revision ? { revision: info.revision } : {}) }
  }
  const bound = bind(target, false)
  return replace(data, [...links, ...sources.map(ref => ({
    ...(typeof settings === 'function' ? settings(ref) : settings), source: bind(ref, true), target: bound, axis,
  }))])
}

/** Remove a single source binding. The shared target and other links survive. */
export function unlinkModelLookAt(data: Model3DData, source: ModelSelection): Model3DData {
  const links = data.lookAt?.links ?? []
  const remaining = links.filter(link => modelSelectionKey(link.source) !== modelSelectionKey(source))
  if (remaining.length === links.length) throw Error('Look At link no longer exists.')
  if (endpoint(data, source)?.frozen) throw Error('Unlock the Look At source first.')
  const path = lookAtWeightPath(source)
  if (data.animation?.clips.some(clip => clip.tracks.some(track => track.target.endsWith('.' + path)))
    || data.wires?.connections.some(wire => wire.source === path || wire.target === path))
    throw Error('Remove the Weight keys and Wires before unlinking Look At.')
  return replace(data, remaining)
}

/** Copy source-owned constraints. Retarget only endpoints in the same copy
 * operation. Shared helpers remain shared between independently movable copies. */
export function copyModelLookAt(data: Model3DData, remap: (ref: LookAtRef) => LookAtRef | undefined): Model3DData {
  if (!data.lookAt) return data
  const copies = data.lookAt.links.flatMap(link => {
    const source = remap(link.source)
    return source ? [{ ...link, source, target: remap(link.target) ?? link.target }] : []
  })
  return copies.length ? replace(data, [...data.lookAt.links, ...copies]) : data
}

/** Structural deletion or revision replacement only removes affected links. */
export function pruneModelLookAt(data: Model3DData): Model3DData {
  pointParents(data) // Never silently reinterpret orphaned local offsets in world space.
  if (!data.lookAt) return data
  const links = data.lookAt.links.filter(l => exists(data, l.source, true) && exists(data, l.target, false))
  return links.length === data.lookAt.links.length ? data : replace(data, links)
}
