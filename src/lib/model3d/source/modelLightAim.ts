import { defaultModelAim, MODEL_SCENE_COORDINATE_LIMIT, modelAimDistance, rotateModelAim } from './modelAim'
import { MIN_SCENE_AIM_DISTANCE, type ModelSceneLight, type ScenePoint } from './modelSceneObjects'

const minimumLightAim = (light: ModelSceneLight) => light.lightType === 'area' ? MIN_SCENE_AIM_DISTANCE : .001
const isSourcePosition = (point: ScenePoint) => [point.x, point.y, point.z].every(coordinate => Math.abs(coordinate) <= MODEL_SCENE_COORDINATE_LIMIT)

/** Use an owned source target when it defines a direction. Older punctual
 * lights can be coincident. Give their editor handles and default view a
 * shared world-metre reference without repairing data while reading it. */
export function effectiveSceneLightTarget(light: ModelSceneLight): ScenePoint {
  return modelAimDistance(light.position, light.target) >= minimumLightAim(light) ? light.target : defaultModelAim(light.position)
}

/** Change the world position while retaining the authored target. Reject
 * out-of-bounds input and motion that makes the light lose its direction. */
export function dragLightPosition(light: ModelSceneLight, position: ScenePoint): ModelSceneLight {
  return isSourcePosition(position) && modelAimDistance(position, light.target) >= minimumLightAim(light)
    && modelAimDistance(position, light.position) !== 0 ? { ...light, position } : light
}

/** Change the target in world metres and leave the light body fixed. A
 * coincident/out-of-bounds sample or an unchanged target is a no-op. */
export function dragLightTarget(light: ModelSceneLight, target: ScenePoint): ModelSceneLight {
  return isSourcePosition(target) && modelAimDistance(light.position, target) >= minimumLightAim(light)
    && modelAimDistance(light.target, target) !== 0 ? { ...light, target } : light
}

/** Turn the aim in place about a world axis. Preserve the source aim radius
 * for valid lights. A legacy coincident light gets a direction only after a
 * nonzero rotation gesture. Point lights still emit in every direction. */
export function rotateSceneLight(light: ModelSceneLight, axis: keyof ScenePoint, degrees: number): ModelSceneLight {
  if (!Number.isFinite(degrees) || degrees % 360 === 0) return light
  const worldAxis = { x: 0, y: 0, z: 0, [axis]: 1 }
  const target = rotateModelAim(light.position, effectiveSceneLightTarget(light), worldAxis, degrees * Math.PI / 180, minimumLightAim(light))
  return dragLightTarget(light, target)
}
