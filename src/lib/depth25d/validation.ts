import type { ChronoScene } from '../types'
import { parseTrackTarget } from '../timeline/TrackTargetParser'

export const DEPTH25D_LIMIT = 1_000_000
/** Finite composition-pixel depth. No coercion or source mutation. */
export function assertDepth25DZ(value: unknown): asserts value is number {
  if (typeof value !== 'number' || !Number.isFinite(value) || Math.abs(value) > DEPTH25D_LIMIT) throw new Error('2.5D Z must be finite and within ±1,000,000 px.')
}

/** Admit portable camera/depth source plus supported scalar channels. Camera
 * settings are static; only Z animates. Flat scenes without payload are untouched.
 * Missing active cameras fail explicitly; normal camera deletion disables view. */
export function assertDepth25DScene(scene: Pick<ChronoScene, 'layers' | 'composition' | 'timelines'>): void {
  const settings = scene.composition.depth25d
  if (settings && (settings.schemaVersion !== 1 || typeof settings.enabled !== 'boolean' || typeof settings.cameraId !== 'string')) throw new Error('Invalid 2.5D viewport settings.')
  for (const layer of scene.layers) {
    if (layer.depth25d) assertDepth25DZ(layer.depth25d.z)
    const camera = layer.camera25d
    if (!camera) continue
    if (layer.type !== 'group' || layer.parentId || layer.instanceOf || layer.pivotLink2d || layer.twoBoneIK2d || layer.motionPath || layer.followPath || !layer.depth25d || scene.layers.some(child => child.parentId === layer.id)
      || camera.schemaVersion !== 1 || !Number.isFinite(camera.focalLength) || camera.focalLength < 1 || camera.focalLength > DEPTH25D_LIMIT
      || !Number.isFinite(camera.near) || camera.near < 1 || camera.near > DEPTH25D_LIMIT) throw new Error('2.5D camera must be an independent empty group with valid focal length and near distance (1..1,000,000 px).')
  }
  if (settings?.enabled && !scene.layers.some(layer => layer.id === settings.cameraId && layer.camera25d)) throw new Error('The active 2.5D camera is missing. Select a camera or return to 2D.')
  for (const timeline of scene.timelines) for (const track of timeline.tracks) {
    const target = parseTrackTarget(track.target)
    if (target?.entityType !== 'layer') continue
    if (target.propertyPath === 'depth25d.z') for (const key of track.keyframes) assertDepth25DZ(key.value)
    else if (target.propertyPath === 'depth25d' || target.propertyPath.startsWith('depth25d.')
      || target.propertyPath === 'camera25d' || target.propertyPath.startsWith('camera25d.')) throw new Error('2.5D Timeline channels support only depth25d.z.')
  }
}
