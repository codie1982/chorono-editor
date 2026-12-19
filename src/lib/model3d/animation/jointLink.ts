import type { ChronoScene, Layer } from '../../types'
import type { OverrideMap } from '../../evaluator'
import type { ModelVector } from '../content/types'
import type { ModelResourceLookup } from '../inspection/types'
import { createEvaluatedWorldMatrixResolver } from '../../geometry/evaluatedWorldMatrix'

export interface JointLink {
  version: 1
  ownerId: string
  instanceId: string
  assetRevision: string
  jointId: string
  socket: ModelVector
  /** Pin suspends existing XY curves. Offset adds their delta from origin. */
  xyMode?: 'pin' | 'offset'
  origin: { x: number; y: number }
}

/** Validate portable fields independently of the decoded asset. A removed
 * owner stays repairable. Never resolve a replacement by display name. */
export function assertJointLink(link: JointLink) {
  if (
    link?.version !== 1 ||
    (link.xyMode !== undefined && link.xyMode !== 'pin' && link.xyMode !== 'offset') ||
    ![link.ownerId, link.instanceId, link.jointId].every(
      (k) => typeof k === 'string' && k.length > 0 && k.length <= 256
    ) ||
    !/^n\d+$/.test(link.jointId) ||
    !/^[a-f0-9]{64}$/.test(link.assetRevision) ||
    ![link.origin?.x, link.origin?.y, link.socket?.x, link.socket?.y, link.socket?.z].every(Number.isFinite)
  )
    throw Error('Invalid 3D joint link. Rebind the target.')
}

/** Project an already-sampled box to the follower parent's local plane.
 * The follower anchor lands on the socket. Optionally add local XY keys
 * as offsets from the original base. Hidden, clipped and missing joints
 * never reuse screen coordinates from a previous frame. */
export function jointPosition(
  scene: ChronoScene,
  layer: Layer,
  timeMs: number,
  frame: OverrideMap,
  lookup: ModelResourceLookup
) {
  const link = layer.modelJoint!
  assertJointLink(link)
  const box = scene.layers.find((l) => l.id === link.ownerId)
  const data = box?.model3d
  if (!box?.size || !data || box === layer || layer.type === 'model3d' || layer.followPath || layer.motionPath)
    throw Error('Choose a live 3D box and a separate 2D follower without a motion path.')
  if (data.boxView && !['box-camera', 'scene-camera'].includes(data.boxView.kind))
    throw Error('Use Live Preview or bake the link before replacing the 3D picture.')
  const project = lookup(data.assetId)?.inspector?.projectJoint
  if (!project) throw Error('Wait for the 3D joint resources or rebind the model.')
  const point = project(data, link, box.size.width, box.size.height, lookup)
  if (!point.visible || box.hidden) return { x: 0, y: 0, visible: false }
  const parent = scene.layers.find((l) => l.id === layer.parentId)
  const world = createEvaluatedWorldMatrixResolver(scene, timeMs, frame)
  const absolute = world(box).applyToPoint(point)
  const p = parent ? world(parent).invert().applyToPoint(absolute) : absolute
  const t = layer.transform
  const dx = link.xyMode === 'offset' ? t.x - link.origin.x : 0
  const dy = link.xyMode === 'offset' ? t.y - link.origin.y : 0
  return { x: p.x - t.anchorX + dx, y: p.y - t.anchorY + dy, visible: true }
}

/** Materialize frame-local XY overrides, preserving selection and animation
 * on unrelated channels. Fail final delivery on unresolved bindings. */
export function projectJointLinks(
  scene: ChronoScene,
  timeMs: number,
  frame: OverrideMap,
  lookup: ModelResourceLookup,
  strict = false
) {
  if (!scene.layers.some((l) => l.modelJoint)) return { scene, overrides: frame }
  const overrides = new Map(frame)
  const layers = scene.layers.map((layer) => {
    if (!layer.modelJoint) return layer
    try {
      const { x, y, visible } = jointPosition(scene, layer, timeMs, frame, lookup)
      if (!visible) return { ...layer, hidden: true }
      overrides.set('layers.' + layer.id + '.transform.x', x)
      overrides.set('layers.' + layer.id + '.transform.y', y)
      return { ...layer, transform: { ...layer.transform, x, y } }
    } catch (e) {
      if (strict) throw e
      return { ...layer, hidden: true }
    }
  })
  return { scene: { ...scene, layers }, overrides }
}
