import type { ChronoScene } from '../types'
import { spatialChannel, usesSpatialSource, SPATIAL_CAMERA_CHANNELS, SPATIAL_LAYER_CHANNELS } from './spatialChannels'
import { parseTrackTarget } from '../timeline/TrackTargetParser'
import type { Depth25DLayerZRange } from './types'

export const DEPTH25D_LIMIT = 1_000_000
export const DEFAULT_LAYER_Z_RANGE: Depth25DLayerZRange = Object.freeze({ min: -DEPTH25D_LIMIT, max: DEPTH25D_LIMIT })
/** Finite composition-pixel depth. No coercion or source mutation. */
export function assertDepth25DZ(value: unknown): asserts value is number {
  if (typeof value !== 'number' || !Number.isFinite(value) || Math.abs(value) > DEPTH25D_LIMIT) throw new Error('2.5D Z must be finite and within ±1,000,000 px.')
}

/** Validate inclusive limits in composition pixels without normalizing or
 * rewriting an existing key. Equal endpoints lock new edits to a single Z. */
export function assertLayerZRange(range: Depth25DLayerZRange): void {
  if (!range || typeof range !== 'object') throw new Error('Choose a valid layer depth range.')
  assertDepth25DZ(range.min)
  assertDepth25DZ(range.max)
  if (range.min > range.max) throw new Error('Minimum layer depth must be less than or equal to maximum depth.')
}

/** Admit portable camera/depth source plus supported scalar channels. Camera
 * focal/near are static; registered spatial scalars animate. Flat scenes without payload are untouched.
 * Missing active cameras fail explicitly; normal camera deletion disables view. */
export function assertDepth25DScene(scene: Pick<ChronoScene, 'layers' | 'composition' | 'timelines'>): void {
  const settings = scene.composition.depth25d
  if (settings && (![1,2].includes(settings.schemaVersion) || typeof settings.enabled !== 'boolean' || typeof settings.cameraId !== 'string')) throw new Error('Invalid 2.5D viewport settings.')
  if (settings?.layerZRange !== undefined) assertLayerZRange(settings.layerZRange)
  const advanced=usesSpatialSource(scene)
  if(advanced && settings?.schemaVersion!==2)throw new Error('Spatial tilt and camera pose require 2.5D schema version 2.')
  for (const layer of scene.layers) {
    if (layer.depth25d && layer.depth25d.z===undefined)throw new Error('Layer depth requires a finite z.')
    if (layer.depth25d) for (const field of SPATIAL_LAYER_CHANNELS) if (layer.depth25d[field] !== undefined) assertDepth25DZ(layer.depth25d[field])
    if (layer.camera25d) for (const field of SPATIAL_CAMERA_CHANNELS) if (layer.camera25d[field] !== undefined) assertDepth25DZ(layer.camera25d[field])
    const camera = layer.camera25d
    if (!camera) continue
    if (layer.depth25d?.tiltXDeg!==undefined || layer.depth25d?.tiltYDeg!==undefined || layer.type !== 'group' || layer.parentId || layer.instanceOf || layer.pivotLink2d || layer.twoBoneIK2d || layer.motionPath || layer.followPath || !layer.depth25d || scene.layers.some(child => child.parentId === layer.id)
      || ![1,2].includes(camera.schemaVersion) || !Number.isFinite(camera.focalLength) || camera.focalLength < 1 || camera.focalLength > DEPTH25D_LIMIT
      || !Number.isFinite(camera.near) || camera.near < 1 || camera.near > DEPTH25D_LIMIT) throw new Error('2.5D camera must be an independent empty group with valid focal length and near distance (1..1,000,000 px).')
  }
  if (settings?.enabled && !scene.layers.some(layer => layer.id === settings.cameraId && layer.camera25d)) throw new Error('The active 2.5D camera is missing. Select a camera or return to 2D.')
  for (const timeline of scene.timelines) for (const track of timeline.tracks) {
    const target = parseTrackTarget(track.target)
    if (target?.entityType !== 'layer') continue
    if (spatialChannel(target.propertyPath)) for (const key of track.keyframes) assertDepth25DZ(key.value)
    else if (target.propertyPath === 'depth25d' || target.propertyPath.startsWith('depth25d.')
      || target.propertyPath === 'camera25d' || target.propertyPath.startsWith('camera25d.')) throw new Error('2.5D Timeline channels support only registered spatial scalar channels.')
  }
}
