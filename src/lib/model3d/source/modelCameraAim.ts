import { Vector3 } from 'three'
import { cameraScreenAxes } from '../inspection/cameraNavigation'
import { cameraFromView, MIN_SCENE_AIM_DISTANCE, viewFromCamera, type ModelSceneCamera, type ScenePoint } from './modelSceneObjects'

/** Move the camera in world metres. A targeted camera keeps its point fixed.
 * A free camera carries its look reference so translation preserves orientation. */
export function positionSceneCamera(camera: ModelSceneCamera, position: ScenePoint): ModelSceneCamera {
  if (camera.aim !== 'free') return { ...camera, position }
  return { ...camera, position, target: {
    x: position.x + (camera.target.x - camera.position.x),
    y: position.y + (camera.target.y - camera.position.y),
    z: position.z + (camera.target.z - camera.position.z),
  } }
}

/** Orient a free camera in place using the view's Y-up angle convention.
 * Yaw and pitch are degrees and roll and reference distance are retained. */
export function orientFreeCamera(camera: ModelSceneCamera, yaw: number, pitch: number): ModelSceneCamera {
  const offset = cameraFromView(camera.id, { ...viewFromCamera(camera), yaw, pitch, targetX: 0, targetY: 0, targetZ: 0 }).position
  return { ...camera, target: {
    x: camera.position.x - offset.x, y: camera.position.y - offset.y, z: camera.position.z - offset.z,
  } }
}

/** Rotate a free camera about its own position and a world axis. Rotate both
 * the aim vector and the screen-up vector, recovering roll about the new aim
 * so turning around the viewing axis still has a visible effect. */
export function rotateFreeCamera(camera: ModelSceneCamera, axis: keyof ScenePoint, degrees: number): ModelSceneCamera {
  if (degrees === 0) return camera
  const radians = degrees * Math.PI / 180, spin = new Vector3()
  spin[axis] = 1
  const { position, target } = camera
  const direction = new Vector3(target.x - position.x, target.y - position.y, target.z - position.z).applyAxisAngle(spin, radians)
  const oldUp = cameraScreenAxes(viewFromCamera(camera)).up
  const rotatedUp = new Vector3(oldUp.x, oldUp.y, oldUp.z).applyAxisAngle(spin, radians)
  const next = { ...camera, target: { x: position.x + direction.x, y: position.y + direction.y, z: position.z + direction.z } }
  const { right, up } = cameraScreenAxes({ ...viewFromCamera(next), roll: 0 })
  const alongUp = rotatedUp.x * up.x + rotatedUp.y * up.y + rotatedUp.z * up.z
  const alongRight = rotatedUp.x * right.x + rotatedUp.y * right.y + rotatedUp.z * right.z
  return { ...next, roll: Math.atan2(-alongRight, alongUp) * 180 / Math.PI }
}

/** Accept a drag target only when the camera can still define a direction.
 * A rejected pointer sample keeps the original camera and creates no history. */
export function dragCameraTarget(camera: ModelSceneCamera, point: ScenePoint): ModelSceneCamera {
  const { position } = camera
  return camera.aim !== 'free' && Math.hypot(point.x - position.x, point.y - position.y, point.z - position.z) >= MIN_SCENE_AIM_DISTANCE
    ? { ...camera, target: point } : camera
}

/** Apply one camera-body drag in world metres. The targeted guide stays put,
 * and free-mode translation carries the aim reference with the body. */
export function dragCameraPosition(camera: ModelSceneCamera, position: ScenePoint): ModelSceneCamera {
  const moved = positionSceneCamera(camera, position)
  return Math.hypot(position.x - moved.target.x, position.y - moved.target.y, position.z - moved.target.z) >= MIN_SCENE_AIM_DISTANCE
    ? moved : camera
}
