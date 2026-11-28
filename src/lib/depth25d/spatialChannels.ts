import { hasSpatialMesh } from '../mesh2d/spatial25d/validation'
import type { ChronoScene } from '../types'
/** Versioned public scalar channels; single source for key/scope/admission/UI. */
export const SPATIAL_CAMERA_CHANNELS = ['positionX', 'positionY', 'rotationXDeg', 'rotationYDeg', 'rotationZDeg'] as const
export const SPATIAL_LAYER_CHANNELS = ['z', 'tiltXDeg', 'tiltYDeg'] as const
export const spatialChannel = (path: string): boolean => SPATIAL_LAYER_CHANNELS.some(key => path === `depth25d.${key}`)
  || SPATIAL_CAMERA_CHANNELS.some(key => path === `camera25d.${key}`)

/** Detect additive v2 source/keys without evaluating them. Focal/near and legacy
 * camera group TRS never trigger promotion; optional zero-valued pose fields do. */
export function usesSpatialSource(scene:Pick<ChronoScene,'layers'|'timelines'>):boolean {
  return scene.layers.some(l=>hasSpatialMesh(l)||l.depth25d?.tiltXDeg!==undefined||l.depth25d?.tiltYDeg!==undefined||SPATIAL_CAMERA_CHANNELS.some(k=>l.camera25d?.[k]!==undefined))
    || scene.timelines.some(t=>t.tracks.some(track=>/\.(?:depth25d\.tilt[XY]Deg|camera25d\.(?:position[XY]|rotation[XYZ]Deg))$/.test(track.target)))
}
