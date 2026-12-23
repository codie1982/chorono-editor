import { Quaternion, Vector3, type Object3D } from 'three'
import { dependencyOrder } from '../../core/graph/dependencyOrder'
import type { ModelInventory } from '../content/types'
import { MODEL_INSTANCE_NODE_ID, modelSelectionKey } from '../inspection/modelSelection'
import type { ModelSelection } from '../inspection/types'
import { SCENE_OBJECT_SELECTION_INSTANCE } from '../source/modelSceneObjects'
import type { Model3DData } from '../types'
import type { LookAtAxis, ModelLookAtLink } from './modelLookAt'

/** Build a topological plan before changing any rotations. A rotating ancestor
 * affects both a source basis and a target pivot. Following a descendant would
 * feed the change back into its own target, even through another link. */
function plan(links: readonly ModelLookAtLink[], ancestors: (ref: ModelSelection) => string[]) {
  const drivers = new Map(links.map(link => [modelSelectionKey(link.source), link]))
  const edges: [string, string][] = []
  drivers.forEach((link, key) => {
    for (const ancestor of [...ancestors(link.source), ...ancestors(link.target)]) {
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
  if (!data.lookAt) return
  const parents = new Map<string, Map<string, string | null>>()
  plan(data.lookAt.links, ({ instanceId, nodeId }) => {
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
  })
}

/** Aim the signed local axis by the shortest arc from this frame's sampled
 * pose. Invert the complete parent affine matrix, including nonuniform scale.
 * Singular transforms and offsets below 1e-10 parent units retain the pose.
 * The antipodal case uses Three's deterministic perpendicular axis. */
function aim(node: Object3D, point: Vector3, axis: LookAtAxis): void {
  const component = axis[1].toLowerCase() as 'x' | 'y' | 'z'
  const sign = Math.sign(node.scale[component]) * (axis[0] === '+' ? 1 : -1)
  if (!sign) return
  if (node.parent) {
    node.parent.updateWorldMatrix(true, false)
    if (!node.parent.matrixWorld.determinant()) return
    node.parent.worldToLocal(point)
  }
  const direction = point.sub(node.position)
  if (!Number.isFinite(direction.lengthSq()) || direction.lengthSq() < 1e-20) return
  const current = new Vector3()
  current[component] = sign
  current.applyQuaternion(node.quaternion).normalize()
  node.quaternion.premultiply(new Quaternion().setFromUnitVectors(current, direction.normalize())).normalize()
  node.updateMatrix()
  node.updateWorldMatrix(false, true)
}

/** Run once after base transforms, animation, Face and IK are sampled. Only
 * runtime rotations change. World-space scene pivots require no visible guide.
 * Missing resources fail before solving so a frame cannot be partially aimed. */
export function applyModelLookAt(data: Model3DData, resolve: (ref: ModelSelection) => Object3D | undefined): void {
  if (!data.lookAt) return
  const nodes = new Map<string, Object3D>(), drivers = new Map<Object3D, string>()
  const pivots = new Map(data.sceneObjects?.objects.map(o => [o.id, o.position]))
  for (const link of data.lookAt.links) {
    for (const ref of [link.source, link.target]) {
      if (ref.instanceId === SCENE_OBJECT_SELECTION_INSTANCE && pivots.has(ref.nodeId)) continue
      const node = resolve(ref)
      if (!node) throw Error('Look At could not resolve a linked object.')
      nodes.set(modelSelectionKey(ref), node)
      if (ref === link.source) drivers.set(node, modelSelectionKey(ref))
    }
  }
  const ordered = plan(data.lookAt.links, ref => {
    const path: string[] = []
    for (let parent = nodes.get(modelSelectionKey(ref))?.parent; parent; parent = parent.parent) {
      const driver = drivers.get(parent)
      if (driver) path.push(driver)
    }
    return path
  })
  for (const { source, target, axis } of ordered) {
    const point = target.instanceId === SCENE_OBJECT_SELECTION_INSTANCE
      ? new Vector3().copy(pivots.get(target.nodeId)!)
      : nodes.get(modelSelectionKey(target))!.getWorldPosition(new Vector3())
    aim(nodes.get(modelSelectionKey(source))!, point, axis)
  }
}
