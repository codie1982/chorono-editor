import type { ChronoScene, Layer } from '../../types'
import type { ActionRegistry } from '../../ai/ActionRegistry'
import type { EditorCommand } from '../commands-keyframe'
import { prepareSetKey } from '../../timeline/authoring/setKey'
import { newDepth25DCamera } from '../../depth25d/camera'
import { assertDepth25DScene, assertDepth25DZ, DEPTH25D_LIMIT } from '../../depth25d'
import { assertLayerAncestors } from '../../scene/hierarchy/assertLayerAncestors'
import { drivenChannelReason } from '../../timeline/authoring/keyableChannels'

export interface ConfigureDepth25D {
  enabled?: boolean; cameraId?: string; cameraZ?: number; focalLength?: number; near?: number
  layerId?: string; z?: number; timelineId?: string; timeMs?: number
}

/** One atomic source command for viewport and native MCP. Enabling creates an
 * empty camera controller only when none exists. Disabling retains depth/keys.
 * Explicit timelineId+timeMs writes Z keys through existing keyframe ownership;
 * plain numeric edits refuse existing drivers/keys. No projected XY is persisted. */
export function makeConfigureDepth25DCmd(scene: ChronoScene, options: ConfigureDepth25D): EditorCommand {
  let next = scene
  let camera = scene.layers.find(layer => layer.id === (options.cameraId ?? scene.composition.depth25d?.cameraId) && layer.camera25d)
  if (options.cameraId && !camera) throw new Error('Choose an existing 2.5D camera controller.')
  const needsCamera = options.enabled === true || options.cameraZ !== undefined || options.focalLength !== undefined || options.near !== undefined
  if (!camera && needsCamera) {
    camera = scene.layers.find(layer => layer.camera25d) ?? newDepth25DCamera()
    if (!scene.layers.includes(camera)) next = { ...next, layers: [...next.layers, camera] }
  }
  if (options.enabled !== undefined || options.cameraId || needsCamera) {
    next = { ...next, composition: { ...next.composition, depth25d: { schemaVersion: 1,
      enabled: options.enabled ?? scene.composition.depth25d?.enabled ?? false,
      cameraId: camera?.id ?? scene.composition.depth25d?.cameraId ?? '' } } }
  }
  const update = (layer: Layer, z: number | undefined, settings?: { focalLength: number; near: number; schemaVersion: 1 }) => {
    assertLayerAncestors(next, layer, { editable: true })
    let replacement = { ...layer, ...(settings ? { camera25d: settings } : {}) }
    if (z !== undefined) {
      assertDepth25DZ(z)
      const path = 'depth25d.z', target = `layers.${layer.id}.${path}`
      const tracks = next.timelines.flatMap(tl => tl.tracks.filter(track => track.target === target))
      if (drivenChannelReason(next, layer, path, options.timelineId
        ? next.timelines.find(tl => tl.id === options.timelineId)?.tracks.find(track => track.target === target) : undefined)) throw new Error('Z has a driver. Edit or bake its driver first.')
      if (options.timelineId !== undefined || options.timeMs !== undefined) {
        if (!options.timelineId || options.timeMs === undefined || !Number.isFinite(options.timeMs) || options.timeMs < 0) throw new Error('Supply timelineId and nonnegative timeMs for an explicit Z key.')
        if (next.timelines.some(tl => tl.id !== options.timelineId && tl.tracks.some(track => track.target === target))) throw new Error('Another Timeline owns this Z channel. Choose that Timeline first.')
        replacement = { ...replacement, depth25d: layer.depth25d ?? { z: 0 } }
        next = { ...next, layers: next.layers.map(item => item.id === layer.id ? replacement : item) }
        const plan = prepareSetKey(next, { timelineId: options.timelineId, layerIds: [layer.id], timeMs: options.timeMs,
          keyset: 'selected', selectedTargets: new Set([target]), authoredValues: new Map([[target, z]]) })
        if (!plan.command || plan.diagnostics.length) throw new Error(plan.diagnostics.map(item => item.reason).join(' ') || 'The Z channel cannot be keyed.')
        next = plan.command.execute(next)
      } else {
        if (tracks.length) throw new Error('Z is animated. Use Set key with its Timeline and time.')
        replacement = { ...replacement, depth25d: { z } }
      }
    }
    next = { ...next, layers: next.layers.map(item => item.id === layer.id ? replacement : item) }
  }
  if (camera && needsCamera) update(camera, options.cameraZ, { ...camera.camera25d!,
    focalLength: options.focalLength ?? camera.camera25d!.focalLength, near: options.near ?? camera.camera25d!.near })
  if (options.layerId !== undefined || options.z !== undefined) {
    const layer = next.layers.find(item => item.id === options.layerId)
    if (!layer || layer.camera25d || layer.type === 'audio' || options.z === undefined) throw new Error('Choose a visual layer/group and supply its Z.')
    update(layer, options.z)
  }
  assertDepth25DScene(next)
  const result = next
  return { label: 'Configure 2.5D viewport', execute: current => {
    if (current !== scene) throw new Error('Scene changed. Read it again before editing 2.5D.')
    return result
  }, undo: () => scene }
}

/** Native API uses the same guarded command as the visible viewport controls. */
export function registerDepth25DActions(registry: ActionRegistry): void {
  if (registry.get('configure_depth25d')) return
  const z = { type: 'number' as const, minimum: -DEPTH25D_LIMIT, maximum: DEPTH25D_LIMIT, description: 'Z in composition pixels, positive away from camera.' }
  registry.register({ id: 'depth25d.configure', toolName: 'configure_depth25d',
    description: 'Opt into planar 2.5D without activating 3D mode. Creates/selects an empty Z camera controller; camera points +Z at composition center. Layer Z adds to parent Z. Disabling restores flat rendering and retains keys/depth. Supply timelineId/timeMs to key Z; static edits preserve animation ownership.',
    parameters: { type: 'object', properties: {
      enabled: { type: 'boolean', description: 'Saved viewport/output option; absent legacy scenes stay flat.' }, cameraId: { type: 'string', description: 'Existing camera controller ID; omit to reuse/create on enable.' }, cameraZ: z,
      focalLength: { type: 'number', minimum: 1, maximum: DEPTH25D_LIMIT, description: 'Static focal distance in px; default 1000.' }, near: { type: 'number', minimum: 1, maximum: DEPTH25D_LIMIT, description: 'Static near clip distance in px; default 1.' },
      layerId: { type: 'string', description: 'Existing visual layer/group for a local depth edit.' }, z,
      timelineId: { type: 'string', description: 'Explicit Timeline for Z keys; requires timeMs.' }, timeMs: { type: 'number', minimum: 0, description: 'Explicit Timeline time in ms for Z keys.' },
    } }, toCommand: (p: ConfigureDepth25D, source) => makeConfigureDepth25DCmd(source, p) })
}
