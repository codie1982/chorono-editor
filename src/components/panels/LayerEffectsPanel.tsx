'use client'
import { filmChoices } from '@/lib/effects/film/fields'
import { SelectControl } from '@/components/inputs/NativeFieldControls'

import { defaultEffectFor, type PluginEffectType } from '@/lib/editor/defaultPluginEffect'
import { canEditLayerEffects, effectParameterLimits } from '@/lib/editor/appearance/appearanceCommands'
import type { Layer } from '@/lib/types'
import type { PluginEffect } from '@/lib/types/effects'
import ScrubInput from '@/components/inputs/ScrubInput'
import ColorInput from '@/components/inputs/ColorInput'

// Small swatches use the same shape to show how each operation changes a layer.
const filmSwatches:Record<string,string>={
  filmOutline:'radial-gradient(circle, #7dd3fc 42%,#1e1b4b 46% 52%,#7dd3fc 55% 60%,transparent 63%)',
  filmLines:'repeating-radial-gradient(circle at 20% 80%,#bae6fd 0 4px,#172554 5px 6px)',
  filmGrade:'linear-gradient(120deg,#312e81,#0891b2 44%,#fde68a 55%,#f97316)',
  filmLight:'radial-gradient(circle at 42% 46%,#fffbeb,#fbbf24 10%,#78350f 32%,#0f172a 72%)',
  filmVignette:'radial-gradient(ellipse,#bae6fd 25%,#1e3a8a 59%,#020617 72%)',
}
export const effectDragType = 'application/x-chorono-effect'
const effects: readonly [PluginEffectType, string][] = [
  ['blur', 'Blur'], ['glow', 'Glow'], ['shadow', 'Shadow'], ['innerShadow', 'Inner Shadow'],
  ['innerGlow', 'Inner Glow'], ['tint', 'Tint'], ['vignette', 'Vignette'],
  ['filmOutline','Outline'], ['filmLines','Detail lines'], ['filmGrade','Color grade'],
  ['filmLight','Local light'], ['filmVignette','Lens shade'],
]

/** Use the installed effect catalog for both the picker and the drag payload. */
export function pluginEffectType(value: string): PluginEffectType | undefined {
  return effects.find(([type]) => type === value)?.[0]
}

/** Human-readable effect name, with the stored type as fallback for plugins. */
export function effectLabel(type: string): string {
  return effects.find(([id]) => type === id)?.[1] ?? type
}

/** Independent effect library. Pointer and keyboard clicks use the selected
 * layer; a drag transmits only the installed effect identifier to the canvas. */
export function LayerEffectsPanel({ layer, onAdd }: { layer: Layer | null; onAdd(layerId: string, type: PluginEffectType): void }) {
  const target = layer && canEditLayerEffects(layer) ? layer : null
  return <div data-panel="effects-library" className="h-full space-y-2 overflow-auto p-3 text-xs">
    <p className="text-slate-400">Drag an effect onto a layer or select a layer and click an effect.</p>
    <div className="flex flex-wrap gap-1.5">
      {effects.map(([type, label], index) => <button key={type} draggable onDragStart={event => {
        event.dataTransfer.setData(effectDragType, type)
        event.dataTransfer.effectAllowed = 'copy'
      }} aria-label={`Add ${label}`} aria-disabled={!target} type="button"
        onClick={() => { if (target) onAdd(target.id, type) }}
        className="grid h-16 w-16 content-center justify-items-center gap-1 rounded border border-slate-700 bg-slate-900 p-1 text-center text-[10px] text-slate-200 hover:border-sky-400 focus-visible:outline focus-visible:outline-sky-300">
        <span aria-hidden="true" className="block h-8 w-8 rounded" style={filmSwatches[type]?{backgroundImage:filmSwatches[type]}:{ backgroundImage: 'url(/desktop/effect-atlas.png)',
          backgroundSize: '400% 200%', backgroundPosition: `${(index % 4) * 100 / 3}% ${index < 4 ? 0 : 100}%` }} />
        {label}
      </button>)}
    </div>
  </div>
}

const numericFields: Record<string, { label: string; step?: number }> = {
  widthPx:{label:'Width (px)',step:.25},lineWidth:{label:'Line width (px)',step:.25},
  edgeThreshold:{label:'Threshold',step:.01},edgeSoftness:{label:'Softness',step:.01},
  ev:{label:'Exposure (EV)',step:.05},warmth:{label:'Warmth',step:.02},saturation:{label:'Saturation',step:.05},
  hue:{label:'Hue (°)'},gamma:{label:'Gamma',step:.02},
  ...Object.fromEntries(['R','G','B'].flatMap(c=>[['gain'+c,{label:c+' gain',step:.02}],['lift'+c,{label:c+' offset',step:.01}]])),
  centerX:{label:'Center X',step:.01},centerY:{label:'Center Y',step:.01},
  spanX:{label:'X radius',step:.01},spanY:{label:'Y radius',step:.01},groundY:{label:'Ground Y',step:.01},
  falloff:{label:'Falloff',step:.1},sigma:{label:'Spread (px)',step:.25},gain:{label:'Gain',step:.05},
  radius: { label: 'Radius (px)' },
  blur: { label: 'Blur (px)' },
  offsetX: { label: 'Offset X (px)' },
  offsetY: { label: 'Offset Y (px)' },
  opacity: { label: 'Opacity', step: 0.05 },
  intensity: { label: 'Intensity', step: 0.05 },
  strength: { label: 'Strength', step: 0.05 },
  innerStop: { label: 'Inner stop', step: 0.05 },
}

/** Edit the installed parameters of one effect. Callers own Undo and authoring
 * scope; hidden plugin values and all other stack entries are preserved. */
export function EffectSettings({ effect, onChange, layers=[] }: { layers?:readonly Layer[]; effect: PluginEffect; onChange(params: PluginEffect['params']): void }) {
  const type = pluginEffectType(effect.type)
  const defaults: PluginEffect['params'] = type ? defaultEffectFor(type).params : {}
  const update = (key: string, value: string | number) => onChange({ [key]: value })
  return <div className="grid min-w-0 gap-2">
    {!type && <p className="text-slate-400">This effect has no built-in controls.</p>}
    {type==='filmLight' && <p className="text-slate-400">Use a point or follow a layer anchor. A 3D joint follower can drive this light.</p>}
    {type==='filmGrade' && <div className="flex flex-wrap gap-1">
      <button type="button" className="rounded border border-slate-600 p-1" onClick={()=>onChange(defaults)}>Neutral</button>
      <button type="button" className="rounded border border-slate-600 p-1" onClick={()=>onChange({...defaults,ev:.25,warmth:.12,saturation:1.08})}>Warm</button>
      <button type="button" className="rounded border border-slate-600 p-1" onClick={()=>onChange({...defaults,warmth:-.18,saturation:.85})}>Cool</button>
    </div>}
    {Object.entries(defaults).map(([key, fallback]) => {
      const value = effect.params[key] ?? fallback
      if(key==='sourceId')return <label key={key} className="quick-appearance-field">Follow
        <SelectControl value={String(value)} className="min-w-0 rounded bg-slate-900 p-1" onChange={e=>update(key,e.target.value)}>
          <option value="">Point</option>
          {!!value&&!layers.some(l=>l.id===value)&&<option value={String(value)}>Missing layer</option>}
          {layers.filter(l=>l.type!=='audio'&&!l.mesh2d?.spatial).map(l=><option key={l.id} value={l.id}>{l.name}</option>)}
        </SelectControl></label>
      if(filmChoices[key])return <label key={key} className="quick-appearance-field">
        {{placement:'Placement',lineMode:'Output',channel:'Edges',lightMode:'Mode'}[key]}
        <SelectControl value={String(value)} className="min-w-0 rounded bg-slate-900 p-1" onChange={e=>update(key,e.target.value)}>
          {filmChoices[key].map(mode=><option key={mode} value={mode}>{mode[0].toUpperCase()+mode.slice(1)}</option>)}
        </SelectControl></label>
      if(type==='filmLight' && ((effect.params.sourceId && (key==='centerX'||key==='centerY')) ||
        (effect.params.lightMode==='contact'?key==='sigma':key==='groundY')))return null
      const field = numericFields[key]
      if (field && typeof fallback === 'number') return <div key={key} className="quick-appearance-field">
        <span>{field.label}</span><ScrubInput fieldLabel={field.label} value={typeof value === 'number' ? value : fallback}
          resetValue={fallback} min={effectParameterLimits[key][0]} max={type === 'innerGlow' && key === 'radius' ? 80 : effectParameterLimits[key][1]}
          step={field.step} onChange={value => update(key, value)} />
      </div>
      if (key === 'color') return <ColorInput key={key} fieldLabel="Effect color" value={String(value)} onChange={value => update(key, value)} />
      if (key === 'blend') return <label key={key} className="quick-appearance-field">Blend
        <SelectControl value={String(value)} className="min-w-0 rounded border border-slate-600 bg-slate-900 p-1"
          onChange={event => update(key, event.target.value)}>
          {['multiply', 'screen', 'overlay', 'color'].map(mode => <option key={mode}>{mode}</option>)}
        </SelectControl>
      </label>
      return null
    })}
  </div>
}
