'use client'

import {
  changeModelCameraSensor, focalLengthFromVerticalFov, MODEL_CAMERA_FOV_LIMITS, MODEL_CAMERA_SENSOR_LIMITS,
  MODEL_CAMERA_SENSOR_PRESETS, modelCameraSensorWidth, verticalFovFromFocalLength, type ModelCameraSensorPreset,
} from '@/lib/model3d/source/modelCameraLens'
import { MODEL_CAMERA_CLIPPING_DEFAULTS, MODEL_CAMERA_CLIPPING_LIMITS, type ModelSceneCamera } from '@/lib/model3d/source/modelSceneObjects'
import { formatModelLength, fromModelMeters, toModelMeters, type ModelMeasurementSettings } from '@/lib/model3d/measurement/modelMeasurement'
import { ModelNumber } from './ModelNumber'

/** Own camera optical and clipping controls. Focal length and FOV are
 * alternative views of the same authored vertical projection. */
export function ModelCameraLensControls({ camera, aspect, settings, keyRoot, onChange }: {
  camera: ModelSceneCamera
  aspect: number
  settings: ModelMeasurementSettings
  keyRoot: string
  onChange(camera: ModelSceneCamera): void
}) {
  const [minimumFov, maximumFov] = MODEL_CAMERA_FOV_LIMITS
  const width = modelCameraSensorWidth(camera.sensor)
  const sensor = camera.sensor ?? 'full-frame'
  const clipping = camera.clipping ?? MODEL_CAMERA_CLIPPING_DEFAULTS
  const limits = MODEL_CAMERA_CLIPPING_LIMITS
  const length = (value: number) => fromModelMeters(value, settings)
  return <fieldset className="space-y-2 border-t border-slate-700 pt-2">
    <legend className="font-medium text-slate-200">Lens &amp; Framing</legend>
    <label className="block space-y-1"><span>Projection</span><select aria-label="Camera projection" value={camera.projection}
      onChange={event => onChange({ ...camera, projection: event.target.value as ModelSceneCamera['projection'] })}
      className="w-full rounded border border-slate-600 bg-slate-800 p-1.5 text-slate-100">
      <option value="perspective">Perspective</option><option value="orthographic">Orthographic</option></select></label>
    {camera.projection === 'perspective' ? <>
      <label className="block space-y-1">Sensor preset
        <select value={typeof sensor === 'string' ? sensor : 'custom'} onChange={event => {
          const choice = event.target.value
          onChange(changeModelCameraSensor(camera, choice === 'custom' ? { widthMm: width } : choice as ModelCameraSensorPreset, aspect))
        }} className="w-full rounded border border-slate-600 bg-slate-800 p-1.5 text-slate-100">
          {Object.entries(MODEL_CAMERA_SENSOR_PRESETS).map(([id, format]) =>
            <option key={id} value={id}>{format.label} · {format.widthMm} mm</option>)}
          <option value="custom">Custom</option>
        </select>
      </label>
      {typeof sensor !== 'string' && <ModelNumber label="Sensor width" unit="mm" value={width}
        min={MODEL_CAMERA_SENSOR_LIMITS[0]} max={MODEL_CAMERA_SENSOR_LIMITS[1]}
        onChange={widthMm => onChange(changeModelCameraSensor(camera, { widthMm }, aspect))} />}
      <ModelNumber label="Focal length" unit="mm" value={focalLengthFromVerticalFov(camera.fov, width, aspect)}
        min={focalLengthFromVerticalFov(maximumFov, width, aspect)} max={focalLengthFromVerticalFov(minimumFov, width, aspect)}
        clampInput onChange={focal => onChange({ ...camera, fov: verticalFovFromFocalLength(focal, width, aspect) })} />
      <ModelNumber label="Field of view (deg)" keyPath={`${keyRoot}.fov`} value={camera.fov} min={minimumFov} max={maximumFov}
        onChange={fov => onChange({ ...camera, fov })} />
      <p className="text-[11px] text-slate-400">Vertical FOV uses the Render output aspect.</p>
    </> : <ModelNumber label={`Orthographic height (${settings.unit})`} keyPath={`${keyRoot}.orthoHeight`} value={length(camera.orthoHeight)}
      min={length(.001)} max={length(100000)} onChange={value => onChange({ ...camera, orthoHeight: toModelMeters(value, settings) })} />}
    <details className="space-y-1">
      <summary className="cursor-pointer">Clipping planes</summary>
      <ModelNumber label={`Camera near clip (${settings.unit})`} value={length(clipping.near)} step={length(limits.separation)}
        min={length(limits.near)} max={length(clipping.far - limits.separation)}
        onChange={value => onChange({ ...camera, clipping: { ...clipping, near: toModelMeters(value, settings) } })} />
      <ModelNumber label={`Camera far clip (${settings.unit})`} value={length(clipping.far)} step={length(1)}
        min={length(clipping.near + limits.separation)} max={length(limits.far)}
        onChange={value => onChange({ ...camera, clipping: { ...clipping, far: toModelMeters(value, settings) } })} />
      <p className="text-[11px] text-slate-400">Visible depth ends at {formatModelLength(clipping.far, settings)}.</p>
    </details>
  </fieldset>
}
