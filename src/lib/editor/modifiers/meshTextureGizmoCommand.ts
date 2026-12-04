import { makeBatchCmd } from '../commands-batch'
import type { EditorCommand } from '../commands-keyframe'
import { makeUpdateLayerCmd } from '../commands-layer'
import { assertViewportTrackOwnership, buildScalarKeyframeCommands, type ScalarKeyEdit, type ViewportKeyframeOptions } from '../viewportKeyframes'
import { setMesh2DTextureTransform } from '../../mesh2d'
import type { MeshTexturePlacementPatch } from '../../mesh2d/MeshTextureGizmoDrag'
import { modifierParameterChannel, modifierParameterPath, sampleModifierParameter } from '../../modifiers/parameterAnimation'
import type { AnimatableValue, ChronoScene, Layer } from '../../types'
import type { Mesh2DTextureTransform } from '../../types/mesh2d'
import { makeSetModifierSettingsCmd } from './commands'
import { drivenChannelReason } from '../../timeline/authoring/keyableChannels'

export interface MeshTextureGizmoEdit {
  readonly command?: EditorCommand
  readonly draft?: ReadonlyMap<string, AnimatableValue>
  readonly warning?: string
}

/** Prepare the whole UV preview and commit against one immutable start scene.
 * Manual stores an animated placement as an explicit Set Key draft. Paused
 * Auto uses the same scalar key policy as ordinary viewport transforms. Legacy
 * image placement never writes modifier channels. Bounds come from descriptors. */
export function prepareMeshTextureGizmoCommand(scene: ChronoScene, layer: Layer, modifierId: string | undefined,
  start: Mesh2DTextureTransform, patch: MeshTexturePlacementPatch, overrides?: ReadonlyMap<string, AnimatableValue>,
  keyframing?: ViewportKeyframeOptions): MeshTextureGizmoEdit {
  const fields = (Object.keys(patch) as (keyof MeshTexturePlacementPatch)[]).filter(key => Math.abs(patch[key]! - start[key]) > 1e-8)
  if (!fields.length) return {}
  if (!modifierId) return { command: makeUpdateLayerCmd(layer.id, { mesh2d: setMesh2DTextureTransform(layer, patch).mesh2d }, layer) }
  const authored: Record<string, number> = {}
  const keys: ScalarKeyEdit[] = []
  const draft = new Map<string, AnimatableValue>()
  let warning: string | undefined
  for (const field of fields) {
    const path = modifierParameterPath(modifierId, field)
    const target = `layers.${layer.id}.${path}`
    const channel = modifierParameterChannel(layer, path)
    if (!channel) continue
    const value = sampleModifierParameter(channel, patch[field])
    if (typeof value !== 'number' || Math.abs(value - start[field]) <= 1e-8) continue
    const track = scene.timelines.find(timeline => timeline.id === keyframing?.timelineId)?.tracks.find(item => item.target === target)
    const driven = drivenChannelReason(scene, layer, path, track)
    if (driven) throw new Error(driven)
    const tracked = scene.timelines.some(timeline => timeline.tracks.some(item => item.target === target && item.keyframes.length > 0))
    if (tracked && !keyframing?.autoKeyframe) {
      assertViewportTrackOwnership(scene, keyframing?.timelineId ?? '', new Set([target]))
      draft.set(target, value)
      continue
    }
    if (!track && overrides?.has(target)) {
      warning = 'Set UV placement in the Timeline or remove its external driver.'
      continue
    }
    authored[field] = value
    keys.push({ layerId: layer.id, target, value })
  }
  const source = keys.length ? makeSetModifierSettingsCmd(scene, layer.id, modifierId, authored) : undefined
  const staged = draft.size ? draft : undefined
  if (!source || !keyframing?.autoKeyframe) return { command: source, draft: staged, warning }
  const keyCommands = buildScalarKeyframeCommands(scene, keys, keyframing)
  if (!keyCommands.length) throw new Error('Choose an active Timeline to key the UV placement.')
  return { command: makeBatchCmd('Edit UV placement', [source, ...keyCommands]), warning }
}
