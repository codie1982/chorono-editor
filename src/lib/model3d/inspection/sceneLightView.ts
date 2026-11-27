import { MODEL_SPOT_FOV, viewFromCamera, type ModelSceneLight } from '../source/modelSceneObjects'
import type { ModelViewCamera } from './types'

/** Build a read-only light view in Y-up world metres. Match the punctual cone
 * and use inspection scale for directional lights. The Area preview adapts
 * spread to the editor's camera FOV range. An explicit point direction or a
 * coincident-target fallback preserves the light's world position. */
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
    fov: light.lightType === 'spot' ? MODEL_SPOT_FOV
      : light.lightType === 'area' ? Math.min(150, Math.max(5, light.area.spread)) : inspection.fov, orthoHeight: inspection.orthoHeight })
}
