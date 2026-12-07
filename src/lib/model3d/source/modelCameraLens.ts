import type { ModelSceneCamera } from './modelSceneObjects'

export const MODEL_CAMERA_SENSOR_PRESETS = {
  'full-frame': { label: 'Full Frame', widthMm: 36 },
  'aps-c-canon': { label: 'APS-C (Canon)', widthMm: 22.3 },
  'aps-c': { label: 'APS-C', widthMm: 23.7 },
  'aps-h': { label: 'APS-H', widthMm: 27.9 },
  'four-thirds': { label: 'Four Thirds', widthMm: 17.3 },
} as const

export type ModelCameraSensorPreset = keyof typeof MODEL_CAMERA_SENSOR_PRESETS
export type ModelCameraSensor = ModelCameraSensorPreset | { widthMm: number }
export const MODEL_CAMERA_FOV_LIMITS = [5, 150] as const
export const MODEL_CAMERA_SENSOR_LIMITS = [1, 200] as const

/** Resolve horizontal sensor size in millimetres. Legacy FOV-only cameras use
 * full frame for lens display without changing any source or framing. */
export function modelCameraSensorWidth(sensor?: ModelCameraSensor): number {
  if (!sensor) return MODEL_CAMERA_SENSOR_PRESETS['full-frame'].widthMm
  return typeof sensor === 'string' ? MODEL_CAMERA_SENSOR_PRESETS[sensor].widthMm : sensor.widthMm
}

/** Camera FOV is vertical. Derive the effective sensor height from output
 * width/height, then use the half-angle pinhole projection in millimetres. */
export function focalLengthFromVerticalFov(verticalFov: number, sensorWidth: number, outputAspect: number): number {
  return sensorWidth / (2 * validAspect(outputAspect) * Math.tan(verticalFov * Math.PI / 360))
}

/** Convert an entered focal length in millimetres to a legal vertical FOV.
 * Clamp very short and long lenses at the existing renderer's FOV bounds. */
export function verticalFovFromFocalLength(focalLength: number, sensorWidth: number, outputAspect: number): number {
  const angle = 360 / Math.PI * Math.atan(sensorWidth / (2 * validAspect(outputAspect) * focalLength))
  return Math.max(MODEL_CAMERA_FOV_LIMITS[0], Math.min(MODEL_CAMERA_FOV_LIMITS[1], angle))
}

/** Swap sensor format while preserving the current physical focal length
 * within supported FOV limits. A format alias of the same size is view-neutral. */
export function changeModelCameraSensor(camera: ModelSceneCamera, sensor: ModelCameraSensor, outputAspect: number): ModelSceneCamera {
  assertModelCameraSensor(sensor)
  const previous = modelCameraSensorWidth(camera.sensor), next = modelCameraSensorWidth(sensor)
  if (previous === next) return { ...camera, sensor }
  const focal = focalLengthFromVerticalFov(camera.fov, previous, outputAspect)
  return { ...camera, sensor, fov: verticalFovFromFocalLength(focal, next, outputAspect) }
}

/** Reject malformed portable presets and out-of-range custom widths. */
export function assertModelCameraSensor(sensor: ModelCameraSensor): void {
  if (typeof sensor === 'string' && Object.hasOwn(MODEL_CAMERA_SENSOR_PRESETS, sensor)) return
  if (typeof sensor !== 'object' || !sensor || !Number.isFinite(sensor.widthMm)
    || sensor.widthMm < MODEL_CAMERA_SENSOR_LIMITS[0] || sensor.widthMm > MODEL_CAMERA_SENSOR_LIMITS[1]) {
    throw new Error('Invalid camera sensor width or preset.')
  }
}

/** Missing display metadata falls back to square framing. */
function validAspect(value: number): number {
  return Number.isFinite(value) && value > 0 ? value : 1
}
