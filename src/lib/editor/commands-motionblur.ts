// ── Motion Blur Bake Command ───────────────────────────────────────────────────
//
// makeBakeMotionBlurCmd — converts real-time motion blur evaluation into
// ordinary animated layers:
//   1. Creates a group layer to contain the trail copies.
//   2. For each trail index i (1..trailCount) creates an editable trail layer with delayed transform keys.
//   3. Sets layer.motionBlur.baked = true so CanvasRenderer skips real-time
//      evaluation and the baked group renders normally.
//
// makeUnbakeMotionBlurCmd — reverses the above, removing the group and its
// trail children and restoring real-time mode.
//
// Both commands are fully undo-safe (execute / undo snapshot pattern).

import type { ChronoScene, Layer, Track, Keyframe } from '../types'
import type { EditorCommand } from './commands-keyframe'
import { newGroupLayer } from '@/lib/registry/definitions/scene/GroupDefinition'
import { cloneSingleLayer } from '@/lib/clone/CloneSingleLayer'
import { DEFAULT_MOTION_BLUR } from '@/lib/defaults'
import { drivenChannelReason } from '@/lib/timeline/authoring/keyableChannels'
import { parseTrackTarget } from '@/lib/timeline/TrackTargetParser'
import { readPropertyPath } from '@/lib/scene/properties/readPropertyPath'

const freshKfId = () => `kf_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`
const freshTrackId = () => `trk_mb_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`

// Properties we time-shift from the source layer
const SHIFTED_PROPS = [
  'transform.x',
  'transform.y',
  'transform.rotationDeg',
  'transform.scaleX',
  'transform.scaleY',
]

function shiftKeyframes(keyframes: Keyframe[], deltaMs: number): Keyframe[] {
  return keyframes.map(kf => ({
    ...kf,
    id:     freshKfId(),
    timeMs: kf.timeMs + deltaMs,
  }))
}

/** Explain when editable trails cannot represent the source. This legacy bake
 * supports a single 2D root with ordinary transform keys on one timeline. */
export function motionBlurBakeReason(scene: ChronoScene, layer: Layer): string | null {
  const mb = layer.motionBlur
  if (!mb?.enabled || mb.baked) return 'Enable live Motion Blur before baking.'
  if (layer.parentId || layer.instanceOf || layer.locked || layer.frozen || layer.hidden || layer.depth25d ||
      scene.composition.depth25d?.enabled || layer.startMs || layer.endMs !== undefined ||
      !['shape', 'text', 'image', 'path', 'spline'].includes(layer.type)) {
    return 'Choose an unlocked, untrimmed 2D root layer.'
  }
  if (!Number.isInteger(mb.trailCount) || mb.trailCount < 3 || mb.trailCount > 12 ||
      !Number.isFinite(mb.frameInterval) || mb.frameInterval < 0 ||
      !Number.isFinite(mb.maxOpacity) || mb.maxOpacity <= 0 || mb.maxOpacity > 1 ||
      !Number.isFinite(scene.composition.frameRate) || scene.composition.frameRate <= 0) {
    return 'Set a valid trail count, frame interval, opacity and frame rate.'
  }
  const owned = scene.timelines.map(timeline => timeline.tracks.filter(track => track.target.startsWith(`layers.${layer.id}.`)))
    .filter(tracks => tracks.length > 0)
  if (owned.length !== 1 || !owned[0].some(track =>
    ['x', 'y'].some(axis => track.target === `layers.${layer.id}.transform.${axis}`)
      && track.keyframes.some(key => key.value !== track.keyframes[0]?.value))) {
    return 'Add at least two Position keys with different positions on one timeline.'
  }
  if (SHIFTED_PROPS.some(property => drivenChannelReason(scene, layer, property)) ||
      owned[0].some(track => {
        const property = parseTrackTarget(track.target)!.propertyPath
        if (drivenChannelReason(scene, layer, property, track)) return true
        if (SHIFTED_PROPS.includes(property)) return false
        // The default Set Key also writes unchanged appearance channels.
        const sourceValue = JSON.stringify(readPropertyPath(layer, property))
        return track.keyframes.some(key => JSON.stringify(key.value) !== sourceValue)
      })) return 'Bake driven channels first and keep non-transform channels static.'
  return null
}

/** Create delayed, editable trail layers beneath the source. The first source
 * key is held before its shifted time; all keys move later by the trail delay.
 * The bake represents fading trails and is applied in a single source undo. */
export function makeBakeMotionBlurCmd(
  scene: ChronoScene,
  layerId: string,
): EditorCommand | null {
  const sourceLayer = scene.layers.find(l => l.id === layerId)
  if (!sourceLayer || motionBlurBakeReason(scene, sourceLayer)) return null
  const mb = sourceLayer.motionBlur!
  const intervalMs = mb.frameInterval > 0
    ? mb.frameInterval
    : 1000 / scene.composition.frameRate

  // Capture the scene snapshot so undo can restore it completely
  const sceneBefore = scene

  // Pre-build the baked artefacts (group + trail layers + new tracks)
  // so the same objects are reused across execute/undo cycles.
  const group = newGroupLayer()
  group.name = `MB: ${sourceLayer.name}`
  group.transform = { ...group.transform, x: 0, y: 0, anchorX: 0, anchorY: 0 }

  // Build trail layers and their time-shifted tracks
  const trailLayers: Layer[] = []
  const addedTracksByTimeline: Map<string, Track[]> = new Map()

  for (let i = mb.trailCount; i >= 1; i--) {
    const { clonedLayer } = cloneSingleLayer(sourceLayer, { mode: 'copy' })
    clonedLayer.parentId = group.id
    clonedLayer.name     = `Trail ${i}`
    clonedLayer.opacity  = sourceLayer.opacity * mb.maxOpacity * (1 - (i - 1) / mb.trailCount)
    // Trails should NOT inherit motionBlur — they'd recurse
    delete clonedLayer.motionBlur

    trailLayers.push(clonedLayer)

    // For each timeline, copy source tracks and time-shift them for this trail
    for (const tl of scene.timelines) {
      const sourceTracks = tl.tracks.filter(t =>
        SHIFTED_PROPS.some(prop => t.target === `layers.${layerId}.${prop}`),
      )
      if (sourceTracks.length === 0) continue

      const newTracks: Track[] = sourceTracks.map(src => ({
        ...src,
        id:        freshTrackId(),
        target:    src.target.replace(`layers.${layerId}.`, `layers.${clonedLayer.id}.`),
        keyframes: shiftKeyframes(src.keyframes, i * intervalMs),
      }))

      const existing = addedTracksByTimeline.get(tl.id) ?? []
      addedTracksByTimeline.set(tl.id, [...existing, ...newTracks])
    }
  }

  group.motionBlurBake = { sourceId: sourceLayer.id, trailIds: trailLayers.map(trail => trail.id) }
  const addedLayerIds  = [group.id, ...trailLayers.map(l => l.id)]
  const addedLayersAll = [group, ...trailLayers]

  return {
    label: `Bake Motion Blur — ${sourceLayer.name}`,

    execute(s: ChronoScene): ChronoScene {
      if (s.layers !== sceneBefore.layers || s.timelines !== sceneBefore.timelines) throw new Error('The source changed before baking.')
      const layers = s.layers.flatMap(layer => layer.id === layerId
        ? [...addedLayersAll, { ...layer, motionBlur: { ...(layer.motionBlur ?? DEFAULT_MOTION_BLUR), baked: true, bakedGroupId: group.id } }]
        : [layer])

      const timelines = s.timelines.map(tl => {
        const extra = addedTracksByTimeline.get(tl.id)
        return extra ? { ...tl, tracks: [...tl.tracks, ...extra],
          layerIds: tl.layerIds ? [...tl.layerIds, ...addedLayerIds] : undefined } : tl
      })

      return { ...s, layers, timelines }
    },

    undo(_s: ChronoScene): ChronoScene {
      // Full snapshot restore — simplest and safest approach
      return sceneBefore
    },
  }
}

/** Validate both ends of the link and the exact original membership before
 * deleting generated layers. A renamed trail is safe. Legacy groups, extra
 * children and partial copies stay editable and are never guessed by name. */
export function motionBlurUnbakeReason(scene: ChronoScene, source: Layer): string | null {
  const mb = source.motionBlur
  if (!mb?.baked || !mb.bakedGroupId) return 'Choose a baked Motion Blur source.'
  const group = scene.layers.find(layer => layer.id === mb.bakedGroupId)
  if (group?.type !== 'group' || group.motionBlurBake?.sourceId !== source.id)
    return 'Cannot verify this Motion Blur group owner. The layers were kept.'
  const ids = new Set(group.motionBlurBake.trailIds)
  const children = scene.layers.filter(layer => layer.parentId === group.id)
  if (ids.size !== mb.trailCount || children.length !== ids.size || ids.has(source.id) || ids.has(group.id) ||
      children.some(child => !ids.has(child.id)) || scene.layers.some(layer => layer.parentId && ids.has(layer.parentId)))
    return 'Motion Blur group membership changed. Restore the original trails before clearing.'
  if ([source, group, ...children].some(layer => layer.locked || layer.frozen))
    return 'Unlock and unfreeze the source, group and trails before clearing.'
  return null
}

/** Both automation paths use the Inspector's admission and snapshot commands. */
export function editMotionBlurBake(scene: ChronoScene, layerId: string, operation: 'bake' | 'unbake'): EditorCommand {
  const layer = scene.layers.find(item => item.id === layerId)
  if (!layer || !['bake','unbake'].includes(operation)) throw new Error('Choose a layer and bake or unbake.')
  const reason = operation === 'bake' ? motionBlurBakeReason(scene, layer) : motionBlurUnbakeReason(scene, layer)
  if (reason) throw new Error(reason)
  return (operation === 'bake' ? makeBakeMotionBlurCmd : makeUnbakeMotionBlurCmd)(scene, layerId)!
}

/**
 * Removes a baked motion blur group and restores real-time mode.
 * Returns null if the layer is not baked.
 */
export function makeUnbakeMotionBlurCmd(
  scene: ChronoScene,
  layerId: string,
): EditorCommand | null {
  const sourceLayer = scene.layers.find(l => l.id === layerId)
  if (!sourceLayer?.motionBlur?.baked || motionBlurUnbakeReason(scene, sourceLayer)) return null

  const groupId     = sourceLayer.motionBlur.bakedGroupId
  const sceneBefore = scene

  return {
    label: `Clear Motion Blur Bake — ${sourceLayer.name}`,

    execute(s: ChronoScene): ChronoScene {
      if (s.layers !== sceneBefore.layers || s.timelines !== sceneBefore.timelines)
        throw new Error('The source changed before clearing Motion Blur.')
      // Membership is exact for this reviewed source.
      const groupChildIds = groupId
        ? s.layers.filter(l => l.parentId === groupId).map(l => l.id)
        : []
      const removeIds = new Set([...(groupId ? [groupId] : []), ...groupChildIds])

      const layers = s.layers
        .filter(l => !removeIds.has(l.id))
        .map(l => l.id === layerId
          ? { ...l, motionBlur: { ...l.motionBlur!, baked: false, bakedGroupId: undefined } }
          : l,
        )

      // Remove tracks that target removed layers
      const timelines = s.timelines.map(tl => ({
        ...tl,
        tracks: tl.tracks.filter(track => {
          const target = parseTrackTarget(track.target)
          return target?.entityType !== 'layer' || !removeIds.has(target.entityId)
        }),
        layerIds: tl.layerIds?.filter(id => !removeIds.has(id)),
      }))

      return { ...s, layers, timelines }
    },

    undo(_s: ChronoScene): ChronoScene {
      return sceneBefore
    },
  }
}
