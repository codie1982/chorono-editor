import { layerDrawActive } from '../../render/visibility/LayerDrawVisibility'
import { frameAtTime } from '../../frameSequence/frameMath'
import type { ChronoScene, Layer } from '../../types'
import type { ModelResourceLookup } from '../inspection/types'
import { assertSceneObjects, type ScenePoint } from '../source/modelSceneObjects'
import type { Model3DData } from '../types'
import { assertJointLink } from './jointLink'

/** Internal capture input. Both IDs must already exist in the evaluated frame.
 * The glow is the pinned 2D layer, whose opacity drives the point light.
 * An optional emitter offset is added in joint-local glTF coordinates before
 * skin pose and instance placement. It never moves the 2D anchor. */
export interface JointPointLight {
  readonly lightId: string
  readonly glowLayerId: string
  readonly offset?: Readonly<ScenePoint>
  /** Optional linear intensity multiplier per source cell. The envelope is
   * supplied once by the capture owner. The native sprite clock handles
   * offsets, looping, held frames and seeks without an independent clock. */
  readonly pulse?: { readonly assetId: string; readonly levels: readonly number[] }
}

/** Evaluate the authored opacity chain at composition time in milliseconds.
 * Camera culling, editor Solo, texture pixels and post effects do not control
 * light energy. Hidden or inactive ancestors turn it off. */
function glowStrength(glow: Layer, layers: ReadonlyMap<string, Layer>, timeMs: number,
  pulse: JointPointLight['pulse']) {
  const seen = new Set<string>()
  let strength = 1
  if (pulse) {
    const seq = glow.frameSequence
    if (glow.type !== 'frameSequence' || !seq || seq.assetId !== pulse.assetId || seq.frameCount !== pulse.levels.length)
      throw Error('Glow pulse does not match its frame sequence.')
    strength = pulse.levels[frameAtTime(timeMs, glow.startMs ?? 0, seq)]
    if (!Number.isFinite(strength) || strength < 0 || strength > 1) throw Error('Invalid glow pulse level.')
  }
  let layer = glow
  for (;;) {
    if (seen.has(layer.id)) throw Error('Cyclic glow layer hierarchy.')
    seen.add(layer.id)
    if (!Number.isFinite(layer.opacity) || layer.opacity < 0 || layer.opacity > 1)
      throw Error('Glow opacity must be between zero and one.')
    strength *= layerDrawActive(layer, timeMs) ? layer.opacity : 0
    if (!layer.parentId) return strength
    const parent = layers.get(layer.parentId)
    if (!parent) throw Error('Missing glow layer parent.')
    layer = parent
  }
}

/** Sample all attachments from one evaluated pose, before geometry isolation.
 * Positions are world metres. A point light's evaluated intensity is multiplied
 * once by its glow envelope. The renderer owns shadowing and distance falloff.
 * The source, timelines and borrowed model resources are never written.
 * Off-screen emitters remain physical lights. A missing bone, stale revision,
 * conflicting binding or unsupported backend fails the entire frame. */
export function sampleJointPointLights(scene: ChronoScene, ownerId: string, data: Model3DData,
  timeMs: number, bindings: readonly JointPointLight[], lookup: ModelResourceLookup): Model3DData {
  if (!bindings.length) return data
  const source = data.sceneObjects
  if (!source || bindings.length > source.objects.length || !Number.isFinite(timeMs))
    throw Error('Invalid light bindings or composition time.')
  const resolver = lookup(data.assetId)?.inspector?.jointSockets
  if (!resolver) throw Error('This renderer cannot sample 3D joint sockets.')
  const layers = new Map(scene.layers.map(layer => [layer.id, layer]))
  const used = new Set<string>()
  const samples = bindings.map(({ lightId, glowLayerId, offset, pulse }) => {
    if (used.has(lightId)) throw Error('A point light can only have one attachment.')
    used.add(lightId)
    const index = source.objects.findIndex(object => object.id === lightId)
    const light = source.objects[index]
    if (light?.kind !== 'light' || light.lightType !== 'point')
      throw Error('Choose an existing point light in the bound scene.')
    const glow = layers.get(glowLayerId)
    const link = glow?.modelJoint
    if (!glow || !link || glow.type === 'model3d' || link.ownerId !== ownerId || (link.xyMode && link.xyMode !== 'pin'))
      throw Error('Use a pinned glow on this model. Screen offsets have no 3D depth.')
    assertJointLink(link)
    const socket = offset ? {
      x: link.socket.x + offset.x, y: link.socket.y + offset.y, z: link.socket.z + offset.z,
    } : link.socket
    const h=link.handoff
    const attached = { ...link, socket, ...(h && offset && {handoff:{...h,socket:{
      x:h.socket.x+offset.x,y:h.socket.y+offset.y,z:h.socket.z+offset.z
    }}}) }
    assertJointLink(attached)
    return { index, light, attached, gain: glowStrength(glow, layers, timeMs, pulse) }
  })
  const poses = resolver(data, samples.map(sample => sample.attached), lookup,timeMs)
  if (poses.length !== samples.length) throw Error('Missing 3D joint pose.')
  const objects = source.objects.slice()
  samples.forEach(({ index, light, gain }, i) => {
    const { position, visible } = poses[i]
    objects[index] = { ...light, position: { ...position }, intensity: visible ? light.intensity * gain : 0 }
  })
  const sceneObjects = { ...source, objects }
  assertSceneObjects(sceneObjects)
  return { ...data, sceneObjects }
}
