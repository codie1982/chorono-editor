import Ajv from 'ajv'
import type { ChronoScene, Layer } from '../../types'
import type { ActionRegistry } from '../../ai/ActionRegistry'
import type { AIToolProperty } from '../../ai/types'
import type { EditorCommand } from '../commands-keyframe'
import { prepareSetKey } from '../../timeline/authoring/setKey'
import { newDepth25DCamera } from '../../depth25d/camera'
import { assertDepth25DScene, assertDepth25DZ, DEPTH25D_LIMIT } from '../../depth25d'
import { assertLayerAncestors } from '../../scene/hierarchy/assertLayerAncestors'
import { SPATIAL_CAMERA_CHANNELS } from '../../depth25d/spatialChannels'
import { drivenChannelReason } from '../../timeline/authoring/keyableChannels'
import type { Depth25DLayerZRange } from '../../depth25d/types'
import { assertLayerZRange, DEFAULT_LAYER_Z_RANGE } from '../../depth25d/validation'

export interface ConfigureDepth25D {
  viewportMode?: 'flat2d' | 'perspective';
  tiltXDeg?: number; tiltYDeg?: number; cameraX?: number; cameraY?: number; cameraRotationXDeg?: number; cameraRotationYDeg?: number; cameraRotationZDeg?: number;
  enabled?: boolean; cameraId?: string; cameraZ?: number; focalLength?: number; near?: number
  layerId?: string; z?: number; timelineId?: string; timeMs?: number
  layerZRange?: Depth25DLayerZRange
}

export type ConfigureDepth25DSource = Omit<ConfigureDepth25D, 'viewportMode'>

/** One atomic source command with a transient editor-view hint for UI/native MCP. Enabling creates an
 * empty camera controller only when none exists. Disabling retains depth/keys.
 * Explicit timelineId+timeMs writes registered spatial keys through existing keyframe ownership;
 * plain numeric edits refuse existing drivers/keys. No projected XY is persisted. */
export function makeConfigureDepth25DCmd(scene: ChronoScene, options: ConfigureDepth25D): EditorCommand {
  let next = scene
  const settings = scene.composition.depth25d
  const layerZRange = options.layerZRange ?? settings?.layerZRange
  if (options.layerZRange !== undefined) assertLayerZRange(options.layerZRange)
  if (options.z !== undefined) {
    const { min, max } = layerZRange ?? DEFAULT_LAYER_Z_RANGE
    assertDepth25DZ(options.z)
    if (options.z < min || options.z > max) throw new Error(`Layer depth must be within ${min} to ${max} px.`)
  }
  const extended = [options.tiltXDeg, options.tiltYDeg, options.cameraX, options.cameraY, options.cameraRotationXDeg, options.cameraRotationYDeg, options.cameraRotationZDeg].some(value => value !== undefined)
  let camera = scene.layers.find(layer => layer.id === (options.cameraId ?? scene.composition.depth25d?.cameraId) && layer.camera25d)
  if (options.cameraId && !camera) throw new Error('Choose an existing 2.5D camera controller.')
  const needsCamera = options.enabled === true || options.cameraZ !== undefined || options.focalLength !== undefined || options.near !== undefined || [options.cameraX, options.cameraY, options.cameraRotationXDeg, options.cameraRotationYDeg, options.cameraRotationZDeg].some(value => value !== undefined)
  if (!camera && needsCamera) {
    camera = scene.layers.find(layer => layer.camera25d) ?? newDepth25DCamera()
    if (!scene.layers.includes(camera)) next = { ...next, layers: [...next.layers, camera] }
  }
  if (options.enabled !== undefined || options.cameraId || needsCamera || extended || options.layerZRange !== undefined) {
    next = { ...next, composition: { ...next.composition, depth25d: { ...settings,
      schemaVersion: extended || settings?.schemaVersion === 2 ? 2 : 1,
      enabled: options.enabled ?? settings?.enabled ?? false,
      cameraId: camera?.id ?? settings?.cameraId ?? '', ...(options.layerZRange ? { layerZRange: { ...options.layerZRange } } : {}) } } }
  }
  const update = (layer: Layer, z: number | undefined, settings?: NonNullable<Layer['camera25d']>, field = 'depth25d.z') => {
    assertLayerAncestors(next, layer, { editable: true })
    let replacement = { ...layer, ...(settings ? { camera25d: settings } : {}) }
    if (z !== undefined) {
      assertDepth25DZ(z)
      const path = field, target = `layers.${layer.id}.${path}`
      const tracks = next.timelines.flatMap(tl => tl.tracks.filter(track => track.target === target))
      if (drivenChannelReason(next, layer, path, options.timelineId
        ? next.timelines.find(tl => tl.id === options.timelineId)?.tracks.find(track => track.target === target) : undefined)) throw new Error('Spatial channel has a driver. Edit or bake its driver first.')
      if (options.timelineId !== undefined || options.timeMs !== undefined) {
        if (!options.timelineId || options.timeMs === undefined || !Number.isFinite(options.timeMs) || options.timeMs < 0) throw new Error('Supply timelineId and nonnegative timeMs for an explicit spatial key.')
        if (next.timelines.some(tl => tl.id !== options.timelineId && tl.tracks.some(track => track.target === target))) throw new Error('Another Timeline owns this spatial channel. Choose that Timeline first.')
        replacement = field.startsWith('depth25d.') ? { ...replacement, depth25d: { z: 0, ...replacement.depth25d, [field.split('.')[1]]: replacement.depth25d?.[field.split('.')[1] as keyof NonNullable<Layer['depth25d']>] ?? 0 } } : replacement
        next = { ...next, layers: next.layers.map(item => item.id === layer.id ? replacement : item) }
        const plan = prepareSetKey(next, { timelineId: options.timelineId, layerIds: [layer.id], timeMs: options.timeMs,
          keyset: 'selected', selectedTargets: new Set([target]), authoredValues: new Map([[target, z]]) })
        if (!plan.command || plan.diagnostics.length) throw new Error(plan.diagnostics.map(item => item.reason).join(' ') || 'The spatial channel cannot be keyed.')
        next = plan.command.execute(next)
      } else {
        if (tracks.length) throw new Error('Spatial channel is animated. Use Set key with its Timeline and time.')
        replacement = field.startsWith('depth25d.')
          ? { ...replacement, depth25d: { z: 0, ...replacement.depth25d, [field.split('.')[1]]: z } }
          : { ...replacement, camera25d: { ...replacement.camera25d!, [field.split('.')[1]]: z } }
      }
    }
    next = { ...next, layers: next.layers.map(item => item.id === layer.id ? replacement : item) }
  }
  if (camera && needsCamera) update(camera, options.cameraZ, { ...camera.camera25d!,
    focalLength: options.focalLength ?? camera.camera25d!.focalLength, near: options.near ?? camera.camera25d!.near })
  if (options.layerId !== undefined || options.z !== undefined || options.tiltXDeg !== undefined || options.tiltYDeg !== undefined) {
    const layer = next.layers.find(item => item.id === options.layerId)
    if (!layer || layer.camera25d || layer.type === 'audio' || [options.z, options.tiltXDeg, options.tiltYDeg].every(value => value === undefined)) throw new Error('Choose a visual layer/group and supply its Z.')
    update(layer, options.z)
    for (const field of ['tiltXDeg', 'tiltYDeg'] as const) if (options[field] !== undefined) update(next.layers.find(l => l.id === layer.id)!, options[field], undefined, 'depth25d.' + field)
  }
  if (camera) {
    const values = [options.cameraX, options.cameraY, options.cameraRotationXDeg, options.cameraRotationYDeg, options.cameraRotationZDeg]
    SPATIAL_CAMERA_CHANNELS.forEach((field, i) => { if (values[i] !== undefined) {
      const current = next.layers.find(l => l.id === camera!.id)!
      update({ ...current, camera25d: { ...current.camera25d!, schemaVersion: 2, [field]: current.camera25d?.[field] ?? 0 } }, values[i], undefined, 'camera25d.' + field)
    } })
  }
  assertDepth25DScene(next)
  const result = next
  return { viewportProjection: options.viewportMode ?? (options.enabled === true ? 'perspective' : undefined), label: 'Configure 2.5D viewport', execute: current => {
    if (current !== scene) throw new Error('Scene changed. Read it again before editing 2.5D.')
    return result
  }, undo: () => scene }
}

const z = { type: 'number', minimum: -DEPTH25D_LIMIT, maximum: DEPTH25D_LIMIT, description: 'Z in composition pixels, positive away from camera.' }
const depthSourceProperties: Record<string, AIToolProperty> = {
  tiltXDeg: z, tiltYDeg: z, cameraX: z, cameraY: z, cameraRotationXDeg: z, cameraRotationYDeg: z, cameraRotationZDeg: z,
  enabled: { type: 'boolean', description: 'Saved output projection; absent legacy scenes stay flat.' }, cameraId: { type: 'string', description: 'Existing camera controller ID; omit to reuse/create on enable.' }, cameraZ: z,
  focalLength: { type: 'number', minimum: 1, maximum: DEPTH25D_LIMIT, description: 'Static focal distance in px; default 1000.' }, near: { type: 'number', minimum: 1, maximum: DEPTH25D_LIMIT, description: 'Static near clip distance in px; default 1.' },
  layerId: { type: 'string', description: 'Existing visual layer/group for a local depth edit.' }, z,
  layerZRange: { type: 'object', properties: { min: z, max: z }, required: ['min', 'max'], additionalProperties: false,
    description: 'Inclusive authoring limits for new layer Z values and explicit Z keys. Existing animation and camera are unchanged.' },
  timelineId: { type: 'string', description: 'Explicit Timeline for spatial keys; requires timeMs.' }, timeMs: { type: 'number', minimum: 0, description: 'Explicit Timeline time in ms for spatial keys.' },
}
const validateDepthSource = new Ajv({ strict: false }).compile<ConfigureDepth25DSource>({
  type: 'object', additionalProperties: false, properties: depthSourceProperties,
})

/** Prepare the same authored depth edit for a source-only script draft. The
 * schema excludes editor inspection mode; the host still owns view admission. */
export function makeConfigureDepth25DSourceCmd(scene: ChronoScene, options: unknown): EditorCommand {
  if (!validateDepthSource(options)) throw new Error('Invalid 2.5D source options. Use the native viewport command to change inspection mode.')
  const { viewportProjection: _view, ...command } = makeConfigureDepth25DCmd(scene, options)
  return command
}

/** Native API uses the same guarded command as the visible viewport controls. */
export function registerDepth25DActions(registry: ActionRegistry): void {
  if (registry.get('configure_depth25d')) return
  registry.register({ id: 'depth25d.configure', toolName: 'configure_depth25d',
    description: 'Independent 2.5D cards in the 2D editor. enabled controls saved output; viewportMode controls transient inspection. Flat inspection locks spatial edits. Layer z/tiltXDeg/tiltYDeg and camera XYZ/rotation are keyable through timelineId/timeMs. Optical XY offsets start at composition center; legacy group TRS stays non-optical. Existing drivers/keys are preserved; 3D workspace is unaffected.',
    parameters: { type: 'object', properties: {
      ...depthSourceProperties,
      viewportMode: { type: 'string', enum: ['flat2d', 'perspective'], description: 'Transient editor inspection view; never changes output camera.' },
    } }, toCommand: (p: ConfigureDepth25D, source) => makeConfigureDepth25DCmd(source, p) })
}
