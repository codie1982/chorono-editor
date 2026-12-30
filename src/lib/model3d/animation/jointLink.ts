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
  /** Fly to another joint of this instance using composition time. */
  handoff?: { jointId:string; socket:ModelVector; startMs:number; endMs:number; lift:number }
  /** Pin suspends existing XY curves. Offset adds their delta from origin. */
  xyMode?: 'pin' | 'offset' | 'motion'
  /** Frozen socket projections in follower-parent pixels at the composition
   * rate, including the exact end. No authored XY channels are replaced. */
  reference?: { fps:number; durationMs:number; points:readonly {x:number;y:number}[] }
  origin: { x: number; y: number }
}

/** Validate portable fields independently of the decoded asset. A removed
 * owner stays repairable. Never resolve a replacement by display name. */
export function assertJointLink(link: JointLink) {
  if (
    link?.version !== 1 ||
    (link.xyMode !== undefined && link.xyMode !== 'pin' && link.xyMode !== 'offset' && link.xyMode !== 'motion') ||
    ![link.ownerId, link.instanceId, link.jointId].every(
      (k) => typeof k === 'string' && k.length > 0 && k.length <= 256
    ) ||
    !/^n\d+$/.test(link.jointId) ||
    !/^[a-f0-9]{64}$/.test(link.assetRevision) ||
    ![link.origin?.x, link.origin?.y, link.socket?.x, link.socket?.y, link.socket?.z].every(Number.isFinite)
  )
    throw Error('Invalid 3D joint link. Rebind the target.')
  const h=link.handoff
  if(h!==undefined&&(!h||typeof h.jointId!=='string'||!/^n\d+$/.test(h.jointId)||
    ![h.socket?.x,h.socket?.y,h.socket?.z,h.startMs,h.endMs,h.lift].every(Number.isFinite)||
    h.startMs<0||h.endMs<=h.startMs||h.endMs>86400000||Math.abs(h.lift)>100))
    throw Error('Choose a valid landing joint, flight interval and height.')
  const ref = link.reference
  if (link.xyMode === 'motion') {
    if (!ref || !Number.isFinite(ref.fps) || ref.fps < 1 || ref.fps > 120 ||
      !Number.isFinite(ref.durationMs) || ref.durationMs <= 0 || !Array.isArray(ref.points) ||
      ref.points.length > 1801 || ref.points.length !== jointSampleCount(ref.durationMs,ref.fps)+1 ||
      ref.points.some(p=>!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)))
      throw Error('Invalid joint motion reference. Capture the path again.')
  } else if (ref !== undefined) throw Error('Only preserved motion can store a joint path.')
}

/** Count full and fractional frame intervals, capping synchronous
 * projection work at the same 1800 intervals as a detached XY bake. */
export function jointSampleCount(durationMs:number,fps:number) {
  const count = Math.ceil(durationMs*fps/1000)
  if (!(count>=1 && count<=1800 && Number.isFinite(fps) && fps>=1 && fps<=120))
    throw Error('Joint sampling requires 1–120 fps and at most 1800 intervals.')
  return count
}

/** Interpolate the captured projection at composition time. Endpoint
 * clamping permits edits to composition length without reading past the
 * stored sample array. A final fractional frame uses its true duration. */
function jointOrigin(link:JointLink,timeMs:number) {
  const ref=link.reference
  if (!ref) return link.origin
  const ms=Math.max(0,Math.min(timeMs,ref.durationMs)), last=ref.points.length-1
  if (ms===ref.durationMs) return ref.points[last]
  const i=Math.min(last-1,Math.floor(ms*ref.fps/1000))
  const begin=i*1000/ref.fps, end=Math.min(ref.durationMs,(i+1)*1000/ref.fps)
  const t=(ms-begin)/(end-begin)
  const a=ref.points[i], b=ref.points[i+1]
  return {x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t}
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
  const point=project(data,link,box.size.width,box.size.height,lookup,timeMs)
  if(!point.visible||box.hidden)return {x:0,y:0,visible:false}
  const world=createEvaluatedWorldMatrixResolver(scene,timeMs,frame)
  const absolute=world(box).applyToPoint(point)
  const parent = scene.layers.find((l) => l.id === layer.parentId)
  const p = parent ? world(parent).invert().applyToPoint(absolute) : absolute
  const t = layer.transform
  const origin = jointOrigin(link,timeMs)
  const offset = link.xyMode === 'offset' || link.xyMode === 'motion'
  const dx = offset ? t.x - origin.x : 0
  const dy = offset ? t.y - origin.y : 0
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
