import { nextKfId } from '../../defaults'
import { prepareRenderFrame } from '../../render/prepareRenderFrame'
import { assertTimelineEditTarget } from '../../timeline/authoring/timelinePropertyScope'
import type { ChronoScene, Layer, Track } from '../../types'
import type { ModelResourceLookup } from '../inspection/types'
import { assertJointLink, jointPosition, jointSampleCount, type JointLink } from './jointLink'

/** Preserve a single frame using an additive offset, or the whole
 * original path using a sampled reference. Both keep all original keys. */
export type JointAlignment = { keepTimeMs?:number; keepMotion?:boolean }
export type JointEdit =
  | ({ kind: 'attach'; layerId: string; link: Omit<JointLink, 'version' | 'origin' | 'reference'> } & JointAlignment)
  | { kind: 'detach'; layerId: string; timeMs: number }
  | { kind: 'bake_link'; layerId: string; timelineId: string; fps: number }
  | { kind: 'clear_link'; layerId: string }

/** One atomic binding edit. Bake samples an explicit root timeline from
 * zero through its endpoint. Refuse to erase existing XY curves or bake an
 * occluded sample as (0,0). Other channels, including wing keys, survive. */
export function editJoint(scene: ChronoScene, edit: JointEdit, lookup: ModelResourceLookup): ChronoScene {
  const layer = scene.layers.find((l) => l.id === edit.layerId)
  if (!layer || layer.locked || layer.instanceOf || layer.type === 'model3d' || layer.followPath)
    throw Error('Choose an editable independent 2D layer.')
  const replace = (value: Layer) => ({ ...scene, layers: scene.layers.map((l) => (l === layer ? value : l)) })
  const { modelJoint, ...free } = layer
  if (edit.kind === 'attach') {
    if (layer.motionPath) throw Error('Remove the motion path before attaching a layer.')
    const box = scene.layers.find((l) => l.id === edit.link.ownerId)
    const data = box?.model3d,
      instance = data?.content?.instances[edit.link.instanceId]
    if (!data || (!instance && edit.link.instanceId !== 'primary'))
      throw Error('Choose an existing 3D box and instance.')
    if (data.boxView && !['box-camera', 'scene-camera'].includes(data.boxView.kind))
      throw Error('Choose Live Preview before attaching a layer.')
    // A projection may depend on either parent chain. Keep these chains
    // independent of other followers so layer order cannot affect a frame.
    const ancestors = (child?: Layer) => {
      const ids = new Set<string>()
      while (child?.parentId) {
        if (ids.has(child.parentId)) throw Error('Circular 2D parent chain.')
        ids.add(child.parentId)
        child = scene.layers.find((candidate) => candidate.id === child!.parentId)
        if (child?.modelJoint) throw Error('Detach the parent joint link first.')
      }
      return ids
    }
    ancestors(layer)
    if (
      ancestors(box).has(layer.id) ||
      scene.layers.some(
        (l) =>
          l.modelJoint &&
          l !== layer &&
          (ancestors(l).has(layer.id) ||
            ancestors(scene.layers.find((box) => box.id === l.modelJoint!.ownerId)).has(layer.id))
      )
    )
      throw Error('A follower cannot parent its box or another linked layer.')
    const inventory = lookup(instance?.assetId ?? data.assetId)?.inventory
    if (
      !inventory ||
      inventory.revision !== edit.link.assetRevision ||
      !inventory.nodes.some((n) => n.id === edit.link.jointId && n.kind === 'Bone') ||
      (edit.link.handoff && !inventory.nodes.some(n=>n.id===edit.link.handoff?.jointId && n.kind==='Bone'))
    )
      throw Error('Rebind the missing or changed 3D joint.')
    const { x, y } = layer.transform
    const link: JointLink = { ...edit.link, xyMode: edit.link.xyMode ?? 'pin', version: 1, origin: modelJoint?.origin ?? { x, y } }
    if (edit.keepMotion || edit.keepTimeMs!==undefined) {
      if ((edit.keepMotion && edit.keepTimeMs!==undefined) || edit.link.xyMode && edit.link.xyMode!=='pin')
        throw Error('Choose one joint alignment mode.')
      const {durationMs,frameRate:fps}=scene.composition
      const projection=(ms:number)=>{
        if (!Number.isFinite(ms) || ms<0 || ms>durationMs) throw Error('Choose a time inside the composition.')
        const frame=prepareRenderFrame(scene,ms)
        const original=frame.index.get(edit.layerId)!
        const pin=jointPosition(frame.scene,{...original,modelJoint:link},ms,frame.overrides,lookup)
        if (!pin.visible) throw Error('Cannot capture a clipped or behind-camera joint at '+ms+' ms.')
        // For a rebind, preserve the old evaluated link, not its suspended keys.
        if (!modelJoint) return {x:pin.x,y:pin.y}
        const old=jointPosition(frame.scene,original,ms,frame.overrides,lookup)
        if (!old.visible) throw Error('Restore the original path before rebinding an invisible joint.')
        return {x:pin.x+original.transform.x-old.x,y:pin.y+original.transform.y-old.y}
      }
      if (edit.keepMotion) {
        const count=jointSampleCount(durationMs,fps)
        const points=Array.from({length:count+1},(_,i)=>projection(i===count?durationMs:i*1000/fps))
        link.xyMode='motion'
        link.reference={fps,durationMs,points}
        link.origin=points[0]
      } else {
        link.origin=projection(edit.keepTimeMs!)
        link.xyMode='offset'
      }
    }
    assertJointLink(link)
    return replace({ ...layer, modelJoint: link })
  }
  if (!modelJoint) throw Error('Select an attached layer.')
  if (edit.kind === 'clear_link') return replace(free)
  const targets = ['x', 'y'].map((k) => 'layers.' + layer.id + '.transform.' + k)
  if (scene.timelines.some((t) => t.tracks.some((track) => targets.includes(track.target))))
    throw Error('Preserve or remove existing XY keys before detaching. Clear link restores the original animation.')
  function sample(timeMs: number) {
    const frame = prepareRenderFrame(scene, timeMs)
    const point = jointPosition(frame.scene, frame.index.get(edit.layerId)!, timeMs, frame.overrides, lookup)
    if (!point.visible) throw Error('Cannot bake a clipped or behind-camera joint at ' + timeMs + ' ms.')
    return point
  }
  if (edit.kind === 'detach') {
    const { x, y } = sample(edit.timeMs)
    return replace({ ...free, transform: { ...free.transform, x, y } })
  }
  const clip = scene.timelines.find((t) => t.id === edit.timelineId)
  if (!clip || !Number.isFinite(edit.fps) || edit.fps < 1 || edit.fps > 120)
    throw Error('Choose a timeline and 1–120 fps.')
  const count = jointSampleCount(clip.durationMs,edit.fps)
  const tracks: Track[] = targets.map((target) => {
    assertTimelineEditTarget(scene, clip.id, target)
    return { target, keyframes: [] }
  })
  for (let i = 0; i <= count; i++) {
    const timeMs = i === count ? clip.durationMs : (i * 1000) / edit.fps
    const point = sample(timeMs)
    for (const [index, value] of Array.from([point.x, point.y].entries()))
      tracks[index].keyframes.push({ id: nextKfId(), timeMs, value, easing: { type: 'linear' } })
  }
  return {
    ...replace(free),
    timelines: scene.timelines.map((t) => (t === clip ? { ...t, tracks: [...t.tracks, ...tracks] } : t)),
  }
}
