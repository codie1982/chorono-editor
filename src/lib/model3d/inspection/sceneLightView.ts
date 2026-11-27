import { viewFromCamera, type ModelSceneLight } from '../source/modelSceneObjects'
import type { ModelViewCamera } from './types'

/** Build a read-only light view in Y-up world metres. Match the existing
 * SpotLight adapter's 60° half angle and use inspection scale for directional
 * lights. An explicit direction is used for point lights. Coincident targets
 * fall back to the inspection direction while keeping the light position. */
export function viewFromSceneLight(light: ModelSceneLight, inspection: ModelViewCamera, pointDirection?: ModelViewCamera): ModelViewCamera {
  const projection = light.lightType === 'directional' ? 'orthographic' : 'perspective'
  const direction = light.lightType === 'point' ? pointDirection : undefined
  const position = light.position
  const fallback = direction || Math.hypot(position.x - light.target.x, position.y - light.target.y, position.z - light.target.z) < .001
  const yaw = (direction ?? inspection).yaw * Math.PI / 180, pitch = (direction ?? inspection).pitch * Math.PI / 180
  const target = fallback ? {
    x: position.x - Math.sin(yaw) * Math.cos(pitch),
    y: position.y - Math.sin(pitch),
    z: position.z - Math.cos(yaw) * Math.cos(pitch),
  } : light.target
  return viewFromCamera({ ...light, kind: 'camera', target, projection, roll: 0,
    fov: light.lightType === 'spot' ? 120 : inspection.fov, orthoHeight: inspection.orthoHeight })
}
