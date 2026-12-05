'use client'

import { fromModelMeters, toModelMeters, type ModelMeasurementSettings } from '@/lib/model3d/measurement/modelMeasurement'
import { ModelNumber } from './ModelNumber'

type Props = { settings: ModelMeasurementSettings; onChange(patch: Partial<ModelMeasurementSettings>): void; disabled: boolean }

/** Scene-owned display units. Both entry points apply through the detail
 * draft with its normal Undo, validation and Apply behavior. */
export function ModelMeasurementControls({ settings, onChange, disabled }: Props) {
  return <div className="space-y-2">
    <fieldset disabled={disabled} className="space-y-2">
      <label className="block space-y-1"><span>Display unit</span>
        <select aria-label="3D display unit" className="w-full rounded border border-slate-600 bg-slate-800 px-2 py-1.5 text-xs text-slate-100"
          value={settings.unit} onChange={event => onChange({ unit: event.target.value as ModelMeasurementSettings['unit'] })}>
          <option value="m">Metres (m)</option><option value="cm">Centimetres (cm)</option>
          <option value="in">Inches (in)</option><option value="px">Design pixels (px)</option>
        </select>
      </label>
      {settings.unit === 'px' && <ModelNumber label="Design pixels per inch" value={settings.pixelsPerInch} step={1} min={24} max={1200}
        integer onChange={pixelsPerInch => onChange({ pixelsPerInch })} />}
    </fieldset>
    <p className="text-[11px] leading-4 text-slate-400">1 scene unit = 1 m. The display unit and design pixel density apply to this scene.</p>
  </div>
}

/** Edit the scene's physical grid spacing. A pane's visual grid toggle and
 * optional interaction snap step are owned separately by that pane. */
export function ModelGridSpacingControls({ settings, onChange, disabled }: Props) {
  const min = .0001, max = 1000
  return <div className="space-y-2">
    <fieldset disabled={disabled} className="space-y-2">
      <ModelNumber key={`${settings.unit}-${settings.pixelsPerInch}`} label={`Base grid spacing (${settings.unit})`}
        value={fromModelMeters(settings.gridBaseMeters, settings)} min={fromModelMeters(min, settings)} max={fromModelMeters(max, settings)}
        onChange={value => onChange({ gridBaseMeters: Math.min(max, Math.max(min, toModelMeters(value, settings))) })} />
      <ModelNumber label="Grid subdivisions" value={settings.subdivisions} step={1} min={1} max={20} integer
        onChange={subdivisions => onChange({ subdivisions })} />
    </fieldset>
    <p className="text-[11px] leading-4 text-slate-400">Major spacing grows with zoom. The base spacing and subdivisions apply to this scene.</p>
  </div>
}
