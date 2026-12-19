'use client'
import type { PbrSurface } from '@/lib/model3d/material/pbrSurface'
import type { ModelMaterial } from '@/lib/model3d/content/types'
import type { FaceUvSource } from '@/lib/model3d/material/faceUvProtection'
import { ToonSurfaceFields } from './material/ToonSurfaceFields'
import { ModelMaterialPresets } from './material/ModelMaterialPresets'
import { ModelNumber } from './ModelNumber'
import { ModelKeyButton } from './ModelAnimationKeyContext'
import { MODEL_TEXTURE_INPUTS } from '@/lib/model3d/material/materialTextureInputs'
import { ModelTextureInput, type ModelTextureChoices } from './texture/ModelTextureInput'

export type MaterialParameterSources = Partial<Record<keyof ModelMaterial, { name: string; detail?: string; open?: () => void }>>

/** Compact, keyboard-accessible dark inspector for the shared metallic/roughness
 * surface contract. The owner performs the actual source edit and Undo step;
 * this component never retains model or GPU state. Imported texture indices
 * remain bound to the exact asset revision and UVs supplied by glTF. */
export function ModelMaterialPanel({ title, surface, onChange, keyRoot, textures, sources, uvSource }: {
  uvSource?: FaceUvSource
  title: string
  surface: PbrSurface & Partial<Pick<ModelMaterial, 'map' | 'normalMap' | 'roughnessMap' | 'metalnessMap' | 'aoMap' | 'emissiveMap'>>
  onChange(patch: Partial<ModelMaterial>): void
  keyRoot?: string
  textures?: ModelTextureChoices
  sources?: MaterialParameterSources
}) {
  const update = (field: keyof ModelMaterial, value: number | string | boolean) => onChange({ [field]: value })
  /** Describe an authored source alongside its editable fallback value. */
  const source = (field: keyof ModelMaterial) => {
    const entry = sources?.[field]
    if (!entry) return null
    return <p className="flex flex-wrap items-center gap-x-1 text-[11px] text-slate-300">
      <span>{entry.detail ?? 'Connected to'}</span>
      {entry.open ? <button type="button" onClick={entry.open}
        className="rounded px-1 text-cyan-300 underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-400">{entry.name}</button>
        : <span>{entry.name}</span>}
    </p>
  }
  const number = (field: 'roughness' | 'metalness' | 'specular' | 'opacity' | 'emissiveIntensity' | 'alphaCutoff' | 'normalStrength' | 'aoStrength', label: string, value: number, max: number, step = .05, disabled = false) =>
    <div key={field}>
      <ModelNumber label={label} value={value} min={0} max={max} step={step} disabled={disabled}
        keyPath={keyRoot && ['roughness', 'metalness', 'opacity'].includes(field) ? `${keyRoot}.${field}` : undefined}
        onChange={next => update(field, next)} />
      {source(field)}
    </div>
  const color = (field: 'color' | 'emissiveColor', label: string, value: string) =>
    <label className="flex min-h-9 items-center justify-between gap-2 text-slate-300">
      <span>{label}</span><span className="flex items-center gap-2">
        {field === 'color' && keyRoot && <ModelKeyButton path={`${keyRoot}.color`} />}
        <input type="color" aria-label={label} value={value} onChange={event => update(field, event.target.value)}
          className="h-7 w-12 cursor-pointer rounded border border-slate-600 bg-slate-800 p-0.5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-400" />
      </span>
    </label>
  return <section aria-label="PBR material" className="space-y-3 text-xs text-slate-300">
    <div className="flex items-center gap-3 rounded-lg border border-slate-700 bg-[#152133] p-3">
      <span aria-hidden="true" className="h-10 w-10 shrink-0 rounded-full border border-white/20 shadow-[inset_-8px_-8px_12px_#0006,0_2px_8px_#0005]" style={{ backgroundColor: surface.color }} />
      <span className="min-w-0"><strong className="block truncate text-sm font-medium text-slate-100">{title}</strong>
        <span className="text-[11px] text-slate-400">Metallic / roughness PBR</span></span>
    </div>
    <ToonSurfaceFields uvSource={uvSource} value={surface.toon} onChange={toon=>onChange({toon})} />
    <ModelMaterialPresets key={keyRoot} surface={surface} onChange={onChange} />
    <details open className="rounded-lg border border-slate-700 bg-[#101a2a] px-3 py-2">
      <summary className="cursor-pointer py-1 font-medium text-cyan-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-400">Surface</summary>
      <div className="space-y-2 border-t border-slate-700 pt-2">
        {color('color', 'Base color', surface.color)}
        {source('color')}
        {source('map')}
        {number('metalness', 'Metallic', surface.metalness, 1)}
        {number('roughness', 'Roughness', surface.roughness, 1)}
        {number('specular', 'Specular', surface.specular ?? 1, 1)}
      </div>
    </details>
    <details className="rounded-lg border border-slate-700 bg-[#101a2a] px-3 py-2">
      <summary className="cursor-pointer py-1 font-medium text-cyan-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-400">Emission & lighting</summary>
      <div className="space-y-2 border-t border-slate-700 pt-2">
        {color('emissiveColor', 'Emission color', surface.emissiveColor ?? '#000000')}
        {number('emissiveIntensity', 'Emission strength', surface.emissiveIntensity ?? 1, 20)}
        {number('normalStrength', 'Normal strength', surface.normalStrength ?? 1, 4, .05, (surface.normalMap ?? -1) < 0 && !sources?.normalMap)}
        {number('aoStrength', 'Occlusion strength', surface.aoStrength ?? 1, 4, .05, (surface.aoMap ?? -1) < 0 && !sources?.aoMap)}
      </div>
    </details>
    <details className="rounded-lg border border-slate-700 bg-[#101a2a] px-3 py-2">
      <summary className="cursor-pointer py-1 font-medium text-cyan-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-400">Transparency & faces</summary>
      <div className="space-y-2 border-t border-slate-700 pt-2">
        <label className="flex items-center justify-between gap-2">Alpha mode
          <select aria-label="Alpha mode" value={surface.alphaMode === 'mask' ? 'mask' : surface.opacity < 1 ? 'blend' : surface.alphaMode ?? 'opaque'}
            onChange={event => onChange(event.target.value === 'opaque' ? { alphaMode: 'opaque', opacity: 1 } : { alphaMode: event.target.value as 'mask' | 'blend' })} className="w-32 rounded border border-slate-600 bg-slate-800 px-2 py-1 focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-400">
            <option value="opaque">Opaque</option><option value="mask">Mask</option><option value="blend">Blend</option>
          </select>
        </label>
        {(surface.alphaMode === 'blend' || surface.opacity < 1) && number('opacity', 'Opacity', surface.opacity, 1)}
        {surface.alphaMode === 'mask' && number('alphaCutoff', 'Mask threshold', surface.alphaCutoff ?? .5, 1)}
        <label className="flex items-center gap-2"><input type="checkbox" checked={surface.doubleSided ?? false}
          onChange={event => update('doubleSided', event.target.checked)} className="accent-cyan-500" />Double sided</label>
      </div>
    </details>
    {(textures?.names.length || MODEL_TEXTURE_INPUTS.some(([field]) => sources?.[field])) ? <details open className="rounded-lg border border-slate-700 bg-[#101a2a] px-3 py-2">
      <summary className="cursor-pointer py-1 font-medium text-cyan-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-400">Textures</summary>
      <div className="space-y-2 border-t border-slate-700 pt-2">
        {MODEL_TEXTURE_INPUTS.map(input => sources?.[input[0]]
          ? <div key={input[0]}><span>{input[1]}</span>{source(input[0])}</div>
          : textures?.names.length ? <ModelTextureInput key={input[0]} input={input} textures={textures} value={surface[input[0]] ?? -1}
            onChange={index => update(input[0], index)} /> : null)}
        {textures?.names.length ? <p className="text-[11px] leading-4 text-slate-500">Embedded textures use the model’s imported UVs. Color maps use sRGB; data maps use linear values.</p> : null}
      </div>
    </details> : null}
  </section>
}
