'use client'
import type { Model3DData } from '@/lib/model3d/types'
import { fromModelMeters, modelMeasurement, toModelMeters } from '@/lib/model3d/measurement/modelMeasurement'
import { activeSceneCamera, MODEL_LIGHT_TYPES, updateSceneObject, viewFromCamera, withSceneLightType, type ModelCameraAim, type ModelLightType, type ModelSceneObject, type ScenePoint } from '@/lib/model3d/source/modelSceneObjects'
import { defaultModelRenderSettings } from '@/lib/model3d/renderSettings/modelRenderSettings'
import { orientFreeCamera, positionSceneCamera } from '@/lib/model3d/source/modelCameraAim'
import { AREA_COVERAGE_LIMITS } from '@/lib/model3d/source/modelAreaLight'
import { dragLightPosition, dragLightTarget, effectiveSceneLightTarget } from '@/lib/model3d/source/modelLightAim'
import { ModelNumber } from './ModelNumber'
import { ModelKeyButton } from './ModelAnimationKeyContext'
import { ModelCameraLensControls } from './ModelCameraLensControls'

/** Properties for a selected authored camera or light. Coordinates are world
 * metres in source and displayed in the scene's chosen measurement unit. */
export function ModelSceneObjectInspector({ data, object, onChange }: {
  data: Model3DData; object: ModelSceneObject; onChange(next: Model3DData): void
}) {
  const settings = modelMeasurement(data)
  const render = data.render ?? defaultModelRenderSettings()
  const renderingCamera = activeSceneCamera(data)?.id === object.id
  const keyRoot = `model3d.sceneObjects.objectsById.${object.id}`
  const change = (next: ModelSceneObject) => { if (next !== object) onChange(updateSceneObject(data, object.id, () => next)) }
  const local = object.kind === 'point' && !!object.parent
  const display = (value: number) => local ? value : fromModelMeters(value, settings)
  const point = (label: 'Position' | 'Target', value: ScenePoint, onPoint: (point: ScenePoint) => void) => <fieldset className="space-y-1 border-t border-slate-700 pt-2">
    <legend className="font-medium text-slate-200">{label} · {local ? 'Parent local' : settings.unit}</legend>
    {(['x', 'y', 'z'] as const).map(axis => <ModelNumber key={`${label}-${axis}-${settings.unit}`} label={`${label} ${axis.toUpperCase()}`}
      keyPath={`${keyRoot}.${label.toLowerCase()}.${axis}`}
      value={display(value[axis])} min={display(-1e5)} max={display(1e5)}
      onChange={number => onPoint({ ...value, [axis]: local ? number : toModelMeters(number, settings) })} />)}
  </fieldset>
  const freeView = object.kind === 'camera' && object.aim === 'free' ? viewFromCamera(object) : null
  return <section aria-label={`${object.kind} properties`} className="space-y-2 border-t border-slate-700 pt-3 text-xs text-slate-300">
    <h3 className="font-semibold text-cyan-300">{object.name}</h3>
    {object.kind === 'point' ? <>
      <p>Point helper · move or key the target. Hidden from renders.</p>
      {point('Position', object.position, position => change({ ...object, position }))}
    </> : object.kind === 'camera' ? <>
      <fieldset className="space-y-1 border-t border-slate-700 pt-2">
        <legend className="font-medium text-slate-200">Transform &amp; Target</legend>
        <label className="block space-y-1"><span>Camera mode</span><select aria-label="Camera mode" value={object.aim ?? 'target'}
          onChange={event => change({ ...object, aim: event.target.value as ModelCameraAim })}
          className="w-full rounded border border-slate-600 bg-slate-800 p-1.5 text-slate-100">
          <option value="target">Targeted</option><option value="free">Free</option></select></label>
        {point('Position', object.position, position => change(positionSceneCamera(object, position)))}
        {freeView ? <>
          <ModelNumber label="Yaw (deg)" value={freeView.yaw} min={-180} max={180} onChange={yaw => change(orientFreeCamera(object, yaw, freeView.pitch))} />
          <ModelNumber label="Pitch (deg)" value={freeView.pitch} min={-90} max={90} onChange={pitch => change(orientFreeCamera(object, freeView.yaw, pitch))} />
        </> : point('Target', object.target, target => change({ ...object, target }))}
        <ModelNumber label="Roll (deg)" keyPath={`${keyRoot}.roll`} value={object.roll} min={-180} max={180} onChange={roll => change({ ...object, roll })} />
      </fieldset>
      <ModelCameraLensControls camera={object} settings={settings} aspect={render.width / render.height} keyRoot={keyRoot} onChange={change} />
      {render.device === 'gpu' && render.shader === 'pbr' && <fieldset className="space-y-1 border-t border-slate-700 pt-2">
        <legend className="font-medium text-slate-200">Exposure</legend>
        <ModelNumber label="PBR scene exposure" unit="EV" min={-6} max={6} value={render.pbrExposure}
          onChange={pbrExposure => onChange({ ...data, render: { ...render, pbrExposure } })} />
      </fieldset>}
      <button type="button" disabled={renderingCamera}
        onClick={() => {
          const next = object.renderable === false ? updateSceneObject(data, object.id, camera => ({ ...camera, renderable: true })) : data
          onChange({ ...next, sceneObjects: { ...next.sceneObjects!, activeCameraId: object.id } })
        }}
        className="w-full rounded border border-slate-600 bg-slate-800 px-2 py-1.5 text-left hover:bg-slate-700 disabled:opacity-50">
        {renderingCamera ? 'Active render camera' : 'Set as render camera'}</button>
    </> : <>
      <label className="block space-y-1"><span>Light type</span><select aria-label="Light type" value={object.lightType}
        onChange={event => change(withSceneLightType(object, event.target.value as ModelLightType))}
        className="w-full rounded border border-slate-600 bg-slate-800 p-1.5 text-slate-100">
        {MODEL_LIGHT_TYPES.map(type => <option key={type} value={type}>{type[0].toUpperCase() + type.slice(1)}</option>)}</select></label>
      {point('Position', object.position, position => change(dragLightPosition(object, position)))}
      {point('Target', effectiveSceneLightTarget(object), target => change(dragLightTarget(object, target)))}
      {object.lightType === 'point' && <p className="text-[11px] text-slate-400">The target controls View from Light. Point lights emit in every direction.</p>}
      {object.lightType === 'area' ? <fieldset className="space-y-1 border-t border-slate-700 pt-2">
        <legend className="font-medium text-slate-200">Area coverage</legend>
        {(['width', 'height', 'range', 'spread'] as const).map(field => {
          const [min, max] = AREA_COVERAGE_LIMITS[field]
          const display = (value: number) => field === 'spread' ? value : fromModelMeters(value, settings)
          const label = field === 'spread' ? 'Spread (deg)' : `${field === 'range' ? 'Coverage range' : `Emitter ${field}`} (${settings.unit})`
          return <ModelNumber key={`${field}-${settings.unit}`} label={label} value={display(object.area[field])} min={display(min)} max={display(max)}
            onChange={value => change({ ...object, area: { ...object.area, [field]: field === 'spread' ? value : toModelMeters(value, settings) } })} />
        })}
        <p className="text-[11px] text-slate-400">Area coverage is visible in the viewport. Area lighting and shadows require a supported renderer.</p>
      </fieldset> : <>
        <div className="flex items-center gap-2"><label className="flex items-center gap-2">Color <input type="color" aria-label="Light color" value={object.color} onChange={event => change({ ...object, color: event.target.value })} /></label>
          <ModelKeyButton path={`${keyRoot}.color`} /></div>
        <ModelNumber label="Intensity" keyPath={`${keyRoot}.intensity`} value={object.intensity} min={0} max={1e5} onChange={intensity => change({ ...object, intensity })} />
        <label className="flex items-center gap-2"><input type="checkbox" checked={object.shadows} onChange={event => change({ ...object, shadows: event.target.checked })} />Cast shadows</label>
      </>}
    </>}
  </section>
}
