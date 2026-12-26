import { Vector3, type Object3D } from 'three'
import { dependencyOrder } from '../../core/graph/dependencyOrder'
import type { ModelInventory } from '../content/types'
import { MODEL_INSTANCE_NODE_ID, modelSelectionKey } from '../inspection/modelSelection'
import type { ModelSelection } from '../inspection/types'
import { SCENE_OBJECT_SELECTION_INSTANCE } from '../source/modelSceneObjects'
import type { Model3DData } from '../types'
import { aimLookAt } from './lookAtRotation'
import type { UnitQuaternion } from '../../geometry/UnitQuaternion'
import { pointParents, type ModelLookAtLink } from './modelLookAt'

/** Build a topological plan before changing any rotations. A rotating ancestor
 * affects both a source basis and a target pivot. Following a descendant would
 * feed the change back into its own target, even through another link. */
function plan(data: Model3DData, ancestors: (ref: ModelSelection) => string[]) {
  const parents = pointParents(data)
  const drivers = new Map(data.lookAt!.links.map(link => [modelSelectionKey(link.source), link]))
  const edges: [string, string][] = []
  drivers.forEach((link, key) => {
    const parent = link.target.instanceId === SCENE_OBJECT_SELECTION_INSTANCE && parents.get(link.target.nodeId)
    const targetPath = parent ? [modelSelectionKey(parent), ...ancestors(parent)] : ancestors(link.target)
    for (const ancestor of [...ancestors(link.source), ...targetPath]) {
      if (drivers.has(ancestor)) edges.push([ancestor, key])
    }
  })
  const { order, blocked } = dependencyOrder(drivers.keys(), edges)
  if (blocked.size) throw Error('Look At cannot follow a descendant or create a hierarchy cycle.')
  return order.map(id => drivers.get(id)!)
}

/** Preflight links against the same decoded glTF parent IDs as the viewport.
 * Source-only projects can defer this check until the resource is prepared. */
export function checkLookAtHierarchy(data: Model3DData, inventory: (instanceId: string) => ModelInventory | undefined): void {
  const parents = new Map<string, Map<string, string | null>>()
  const ancestors = ({ instanceId, nodeId }: ModelSelection) => {
    if (!data.content?.instances[instanceId] || nodeId === MODEL_INSTANCE_NODE_ID) return []
    if (!parents.has(instanceId)) {
      const source = inventory(instanceId)
      if (!source || source.revision !== data.content.instances[instanceId].revision) throw Error('Load the linked model before editing Look At.')
      parents.set(instanceId, new Map(source.nodes.map(n => [n.id, n.parentId])))
    }
    const tree = parents.get(instanceId)!
    if (!tree.has(nodeId)) throw Error('The linked node is missing from this model.')
    const path = [modelSelectionKey({ instanceId, nodeId: MODEL_INSTANCE_NODE_ID })]
    for (let id = tree.get(nodeId); id; id = tree.get(id)) {
      if (path.length > tree.size) throw Error('Invalid model node hierarchy.')
      path.push(modelSelectionKey({ instanceId, nodeId: id }))
    }
    return path
  }
  pointParents(data).forEach(parent => ancestors(parent))
  if (data.lookAt) plan(data, ancestors)
}

export interface LookAtCapture {
  readonly sources: ReadonlySet<string>
  readonly offsets: Map<string, UnitQuaternion>
}

/** Run once after base transforms, animation, Face and IK are sampled. Only
 * runtime rotations change. An optional one-shot capture leaves selected
 * sources at their sampled pose and writes detached corrections by source.
 * Return scene guides in world space without altering authored local points.
 * Missing resources fail before solving so a frame cannot be partially aimed. */
export function applyModelLookAt(data: Model3DData, resolve: (ref: ModelSelection) => Object3D | undefined, capture?: LookAtCapture) {
  const objects = data.sceneObjects?.objects ?? []
  const parents = pointParents(data)
  if (!data.lookAt && !parents.size) return objects
  const nodes = new Map<string, Object3D>(), drivers = new Map<Object3D, string>()
  const pivots = new Map(data.sceneObjects?.objects.map(o => [o.id, o.position]))
  const frames = new Map<string, Object3D>()
  parents.forEach((parent, id) => {
    const node = resolve(parent)
    if (!node) throw Error('Could not resolve the Point parent.')
    nodes.set(modelSelectionKey(parent), node)
    frames.set(id, node)
  })
  const worldPoint = (id: string) => {
    const point = new Vector3().copy(pivots.get(id)!)
    return frames.get(id)?.localToWorld(point) ?? point
  }
  for (const link of data.lookAt?.links ?? []) {
    for (const ref of [link.source, link.target]) {
      if (ref.instanceId === SCENE_OBJECT_SELECTION_INSTANCE && pivots.has(ref.nodeId)) continue
      const node = resolve(ref)
      if (!node) throw Error('Look At could not resolve a linked object.')
      nodes.set(modelSelectionKey(ref), node)
      if (ref === link.source) drivers.set(node, modelSelectionKey(ref))
    }
  }
  const ordered = data.lookAt && plan(data, ref => {
    const path: string[] = []
    for (let parent = nodes.get(modelSelectionKey(ref))?.parent; parent; parent = parent.parent) {
      const driver = drivers.get(parent)
      if (driver) path.push(driver)
    }
    return path
  })
  for (const link of ordered ?? []) {
    const { source, target } = link
    const point = target.instanceId === SCENE_OBJECT_SELECTION_INSTANCE
      ? worldPoint(target.nodeId)
      : nodes.get(modelSelectionKey(target))!.getWorldPosition(new Vector3())
    const key = modelSelectionKey(source), record = !!capture?.sources.has(key)
    const offset = aimLookAt(nodes.get(key)!, point, link, record)
    if (record && !offset) throw Error('Cannot capture offset. Move the target away from the pivot and check the source scale.')
    if (offset) capture!.offsets.set(key, offset)
  }
  if (!parents.size) return objects
  return objects.map(object => {
    if (object.kind !== 'point' || !frames.has(object.id)) return object
    const { x, y, z } = worldPoint(object.id)
    const { parent, ...guide } = object
    return { ...guide, position: { x, y, z } }
  })
}
