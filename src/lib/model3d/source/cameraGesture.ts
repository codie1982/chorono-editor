import type { Model3DData } from '../types'
import { panCamera, rollCamera, zoomCamera, type NavigableCamera } from '../inspection/cameraNavigation'
/** Orbit a detached camera in CSS pixels while preserving projection/framing
 * fields supplied by an inspection caller. Pitch includes exact pole views. */
export function orbitCamera<T extends { yaw: number; pitch: number }>(camera: T, dx: number, dy: number): T {
  return { ...camera, yaw: camera.yaw + dx * .4, pitch: Math.max(-90, Math.min(90, camera.pitch + dy * .4)) }
}
export type CameraGestureMode = 'orbit' | 'tilt' | 'pan' | 'dolly' | 'roll'

/** Derive a detached camera from CSS-pixel motion. Orbit and tilt use degrees,
 * while pan and dolly preserve projection fields in the caller's camera type.
 * The viewport supplies the gesture threshold and owns the camera update. */
export function cameraForGesture<T extends NavigableCamera>(input: T, dx: number, dy: number, mode: CameraGestureMode): T {
  const camera = mode === 'orbit' ? orbitCamera(input, dx, dy) : { ...input }
  if (mode === 'tilt') camera.pitch = Math.max(-90, Math.min(90, camera.pitch + dy * .4))
  return mode === 'dolly' ? zoomCamera(camera, Math.exp(-dy * .008))
    : mode === 'pan' ? panCamera(camera, dx, dy) : mode === 'roll' ? rollCamera(camera, dx * .4) : camera
}

/** Apply the same pointer math to the legacy boxed 3D scene camera source. */
export function cameraGesture(source: Model3DData, dx: number, dy: number, mode: CameraGestureMode): Model3DData {
  return { ...source, camera: cameraForGesture(source.camera, dx, dy, mode) }
}
