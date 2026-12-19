// ── GradientInput ───────────────────────────────────────────────────────────────
//
// Edits five gradient types, angle, and color/alpha/position stops. The preview
// uses the same Canvas paint adapter as the scene. Hosts own source/history.

'use client'
import { useEffect } from 'react'
import type { GradientFill, GradientStop } from '@/lib/types'
import ColorInput from './ColorInput'
import ScrubInput from './ScrubInput'
import { identifiedGradient } from '@/lib/paint/gradientChannels'
import { TimelinePropertyKey } from './TimelinePropertyKey'
import { NumericPropertyScope } from './expressions/NumericPropertyContext'
import { GradientRamp } from '@/components/paint/GradientRamp'
import { addGradientStop, gradientInsertionOffset, MAX_GRADIENT_STOPS } from '@/lib/paint/gradientStops'
import { TextInput } from './TextInput'

interface Props {
  path?: string
  value:    GradientFill | undefined
  onChange: (g: GradientFill) => void
}

const DEFAULT_GRADIENT: GradientFill = {
  type: 'linear',
  angle: 90,
  stops: [
    { offset: 0, color: '#6366F1' },
    { offset: 1, color: '#EC4899' },
  ],
}

function coerce(value: GradientFill | undefined): GradientFill {
  if (!value || !Array.isArray(value.stops) || value.stops.length < 2) {
    return DEFAULT_GRADIENT
  }
  return value
}

/** Bind individual ramp leaves only for layer-backed paints. Preserve source
 * order on crossings. Editing a legacy ramp persists its inferred identities. */
export default function GradientInput({ value, onChange: change, path }: Props) {
  const g = identifiedGradient(coerce(value))
  const onChange = (next: GradientFill) => change(identifiedGradient(next))
  const end = Math.max(...g.stops.map(s => s.offset))

  // Seed a real gradient the first time the editor appears with none stored, so
  // the canvas shows a gradient immediately on switching the fill to 'gradient'.
  useEffect(() => {
    if (!value || !Array.isArray(value.stops) || value.stops.length < 2) {
      onChange(DEFAULT_GRADIENT)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const update = (patch: Partial<GradientFill>) => onChange({ ...g, ...patch })

  const updateStop = (i: number, patch: Partial<GradientStop>) => {
    const stops = g.stops.map((s, idx) => (idx === i ? { ...s, ...patch } : s))
    onChange({ ...g, stops })
  }

  const addStop = () => onChange(addGradientStop(g, gradientInsertionOffset(g)))

  const removeStop = (i: number) => {
    if (g.stops.length <= 2) return   // keep at least two
    onChange({ ...g, stops: g.stops.filter((_, idx) => idx !== i) })
  }

  const selectClass =
    "w-full bg-gray-800 border border-gray-600 rounded px-2 py-1 text-xs text-gray-200 " +
    "focus:outline-none focus:border-blue-500"

  return (
    <NumericPropertyScope path="" label="Gradient"><div className="flex flex-col gap-2">
      {/* Preview bar */}
      <GradientRamp gradient={g} onChange={onChange} />

      {/* Type + angle */}
      <div className="grid grid-cols-2 gap-2">
        <label className="flex flex-col gap-0.5">
          <span className="text-[10px] text-gray-500 uppercase tracking-wide">Type</span>
          <TextInput value={g.type} fieldLabel="Gradient type" options={[{value:'linear',label:'Linear'},{value:'radial',label:'Radial'},{value:'angle',label:'Angle'},{value:'reflected',label:'Reflected'},{value:'diamond',label:'Diamond'}]}
            onChange={type => update({type: type as GradientFill['type']})} className={selectClass} />
        </label>
        {g.type !== 'radial' && (
          <label className="flex flex-col gap-0.5">
            <span className="text-[10px] text-gray-500 uppercase tracking-wide">Angle °</span>
            {path && <TimelinePropertyKey path={path + '.angle'} label="Gradient angle" value={g.angle ?? 0} />}
            <ScrubInput propertyPath={path && path + '.angle'}
              fieldLabel="Gradient angle" value={g.angle ?? 0}
              min={0}
              max={360}
              step={1}
              onChange={(v) => update({ angle: v })}
            />
          </label>
        )}
      </div>

      {/* Stops */}
      <div className="flex flex-col gap-1">
        <span className="text-[10px] text-gray-500 uppercase tracking-wide">Stops</span>
        {g.stops.map((s, i) => {
          const prefix = path && path + '.stops.' + s.id + '.'
          const label = 'Gradient stop ' + (i + 1)
          return <div key={s.id} className="flex min-w-0 flex-col gap-1 border-t border-slate-700 py-1">
            <div className="flex items-center gap-1">
              <div className="min-w-0 flex-1"><ColorInput propertyPath={prefix && prefix + 'color'}
                fieldLabel={label + ' color'} value={s.color} onChange={color => updateStop(i, { color })} /></div>
              {prefix && <TimelinePropertyKey path={prefix + 'color'} label={label + ' color'} value={s.color} />}
              <button type="button" title="Remove stop" aria-label={'Remove ' + label} disabled={g.stops.length <= 2}
                className="h-6 w-6 text-xs hover:bg-red-950 disabled:opacity-30" onClick={() => removeStop(i)}>×</button>
            </div>
            {(['offset','opacity','midpoint'] as const).map(key => {
              if (key === 'midpoint' && s.offset >= end) return null
              const factor = key === 'opacity' ? 1 : 100
              const name = key === 'offset' ? 'position' : key === 'opacity' ? 'alpha' : 'midpoint'
              const title = label + ' ' + name
              const source = s[key] ?? (key === 'opacity' ? 100 : .5)
              return <div className="flex flex-wrap items-center gap-1" key={key}>
                <span className="w-16 text-[11px] capitalize text-slate-300">{name} %</span>
                <div className="min-w-24 flex-1"><ScrubInput fieldLabel={title} value={source * factor}
                  propertyPath={factor === 1 && prefix ? prefix + key : undefined}
                  min={key === 'midpoint' ? .1 : 0} max={key === 'midpoint' ? 99.9 : 100} step={1}
                  resetValue={key === 'midpoint' ? 50 : key === 'opacity' ? 100 : 100 * i / (g.stops.length - 1)}
                  onChange={v => updateStop(i, { [key]: v / factor })} /></div>
                {prefix && <TimelinePropertyKey path={prefix + key} label={title} value={source} />}
              </div>
            })}
          </div>
        })}
        <button
          type="button"
          onClick={addStop} disabled={g.stops.length >= MAX_GRADIENT_STOPS}
          className="self-start text-[11px] text-blue-400 hover:text-blue-300 mt-0.5"
        >
          + Add stop
        </button>
      </div>
    </div></NumericPropertyScope>
  )
}
