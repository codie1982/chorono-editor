import { dependencyOrder } from '../../core/graph/dependencyOrder'
import type { Model3DData } from '../types'
import type { ModelSelection } from '../inspection/types'
import { MODEL_INSTANCE_NODE_ID, modelSelectionKey } from '../inspection/modelSelection'
import { PRIMITIVE_SELECTION_INSTANCE } from '../modeling/poly/primitiveSource'
import { SHAPE_SELECTION_INSTANCE } from '../modeling/creation/nativeShapeSource'
import { SCENE_OBJECT_SELECTION_INSTANCE } from '../source/modelSceneObjects'

export const LOOK_AT_AXES = ['+Z', '-Z', '+X', '-X', '+Y', '-Y'] as const
export type LookAtAxis = typeof LOOK_AT_AXES[number]
export interface LookAtRef extends ModelSelection { readonly revision?: string }
export interface ModelLookAtLink { readonly source: LookAtRef; readonly target: LookAtRef; readonly axis: LookAtAxis }
export interface ModelLookAtSource { readonly version: 1; readonly links: readonly ModelLookAtLink[] }

/** Resolve authored object identity without allocating renderer objects. Imported
 * addresses bind to the exact inventory revision, including instance pivots. */
function endpoint(data: Model3DData, ref: ModelSelection) {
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
  if (!instance?.nodes || (nodeId !== MODEL_INSTANCE_NODE_ID && !Object.hasOwn(instance.nodes, nodeId))) return
  return { frozen: instance.frozen || instance.nodes[nodeId]?.frozen, revision: instance.revision, canRotate: true }
}

/** Reject stale addresses, including rebinding the same node index after reimport. */
function exists(data: Model3DData, ref: LookAtRef, source: boolean): boolean {
  const found = ref && endpoint(data, ref)
  return !!found && (!source || found.canRotate) && found.revision === ref.revision
    && Object.keys(ref).every(k => ['instanceId','nodeId','revision'].includes(k))
}

/** Validate the portable graph without mutating its source. Each pivot can
 * have one driver. Hierarchy dependencies additionally need decoded parents. */
export function assertModelLookAt(data: Model3DData): void {
  const graph = data.lookAt
  if (graph === undefined) return
  if (graph?.version !== 1 || !Array.isArray(graph.links) || !graph.links.length || graph.links.length > 128
    || Object.keys(graph).some(key => key !== 'version' && key !== 'links')) throw Error('Invalid Look At graph (1–128 links).')
  const sources = new Set<string>(), edges: [string,string][] = []
  for (const link of graph.links) {
    if (!link || !LOOK_AT_AXES.includes(link.axis) || Object.keys(link).some(k => !['source','target','axis'].includes(k))
      || !exists(data, link.source, true) || !exists(data, link.target, false)) throw Error('Invalid or missing Look At object or axis.')
    const source = modelSelectionKey(link.source)
    if (sources.has(source)) throw Error('A Look At source can only have one target.')
    if (link.source.instanceId === link.target.instanceId && link.source.nodeId === MODEL_INSTANCE_NODE_ID)
      throw Error('An assembly cannot follow its own contents.')
    sources.add(source)
    edges.push([modelSelectionKey(link.target), source])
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
export function linkModelLookAt(data: Model3DData, sources: readonly ModelSelection[], target: ModelSelection, axis: LookAtAxis): Model3DData {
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
  return replace(data, [...links, ...sources.map(ref => ({ source: bind(ref, true), target: bound, axis }))])
}

/** Remove a single source binding. The shared target and other links survive. */
export function unlinkModelLookAt(data: Model3DData, source: ModelSelection): Model3DData {
  const links = data.lookAt?.links ?? []
  const remaining = links.filter(link => modelSelectionKey(link.source) !== modelSelectionKey(source))
  if (remaining.length === links.length) throw Error('Look At link no longer exists.')
  if (endpoint(data, source)?.frozen) throw Error('Unlock the Look At source first.')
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
  if (!data.lookAt) return data
  const links = data.lookAt.links.filter(l => exists(data, l.source, true) && exists(data, l.target, false))
  return links.length === data.lookAt.links.length ? data : replace(data, links)
}
