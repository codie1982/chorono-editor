import { useEffect, useRef, useState } from 'react'
import type { ModelSnapTargets } from '@/lib/model3d/modeling/object-tools/collectModelSnapTargets'
import { fromModelMeters, toModelMeters, type ModelMeasurementSettings } from '@/lib/model3d/measurement/modelMeasurement'
import { WelcomeIcon } from '@/components/welcome/WelcomeIcon'
import { ModelNumber } from './ModelNumber'
import styles from '../ItemDetailWorkspace.module.css'

export interface ModelSnapSettings extends ModelSnapTargets {
  enabled: boolean; grid: boolean; angle: boolean; scale: boolean
  radiusPx?: number; gridStepMeters?: number; angleDegrees?: number; scalePercent?: number
}
export const defaultModelSnap: ModelSnapSettings = { enabled: false, grid: true, origins: true, vertices: true, midpoints: true, angle: true, scale: true }
const tabs = ['Targets', 'Grid', 'Options'] as const

/** Resolve the active pane's grid spacing in scene-local metres. Zero turns
 * off grid acquisition without changing the saved scene measurement. */
export function modelSnapGridStep(settings: ModelSnapSettings, measurement: ModelMeasurementSettings): number {
  return settings.enabled && settings.grid ? settings.gridStepMeters ?? measurement.gridBaseMeters : 0
}

/** Snap is viewport state shared by construction, line drawing and move
 * gestures. All controls are keyboard reachable and stay outside scene Undo. */
export function ModelSnapControls({ settings, measurement, onChange, disabled, open, onOpenChange }: {
  settings: ModelSnapSettings; measurement: ModelMeasurementSettings; onChange(value: ModelSnapSettings): void; disabled?: boolean
  open: boolean; onOpenChange(open: boolean): void
}) {
  const details = useRef<HTMLDetailsElement>(null)
  const [tab, setTab] = useState<typeof tabs[number]>('Targets')
  useEffect(() => {
    if (open) details.current?.querySelector<HTMLElement>('input:not(:disabled)')?.focus({ preventScroll: true })
  }, [open])
  const toggle = (key: 'enabled' | 'grid' | 'origins' | 'vertices' | 'midpoints' | 'angle' | 'scale', label: string) =>
    <label key={key} className="flex items-center gap-2 py-1"><input type="checkbox" aria-label={label} checked={settings[key]}
      onChange={event => onChange({ ...settings, [key]: event.target.checked })} />{label}</label>
  const setNumber = (key: 'radiusPx' | 'gridStepMeters' | 'angleDegrees' | 'scalePercent', value: number) =>
    onChange({ ...settings, [key]: value })
  return <details ref={details} open={open} onToggle={event => onOpenChange(event.currentTarget.open)}
    onKeyDown={event => {
      if (!open || event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      onOpenChange(false)
      details.current?.querySelector('summary')?.focus({ preventScroll: true })
    }}
    className="text-xs text-slate-200">
    <summary role="button" aria-label={`Snap ${settings.enabled ? 'On' : 'Off'}`} aria-expanded={open} data-enabled={settings.enabled}
      title={settings.enabled ? '3D Snap is on' : '3D Snap is off'}><WelcomeIcon name="magnet" size={17} /></summary>
    <fieldset disabled={disabled} aria-label="3D Snap" className={`${styles.modelToolPopover} mt-2 w-72 space-y-2 rounded-md border border-slate-600 bg-[#101b2d] p-3 shadow-xl`}>
      {toggle('enabled', 'Enable 3D Snap')}
      <div role="tablist" aria-label="Snap settings sections" className="grid grid-cols-3 gap-1 border-y border-slate-700 py-1" onKeyDown={event => {
        if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
        event.preventDefault()
        const next = (tabs.indexOf(tab) + (event.key === 'ArrowRight' ? 1 : 2)) % tabs.length
        setTab(tabs[next])
        event.currentTarget.querySelectorAll('button')[next]?.focus()
      }}>
        {tabs.map(item => <button type="button" key={item} role="tab" tabIndex={item === tab ? 0 : -1} aria-selected={item === tab}
          onClick={() => setTab(item)}
          className={`rounded px-1 py-1.5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-300 ${item === tab ? 'bg-sky-900 text-white' : 'text-slate-300 hover:bg-slate-700'}`}>{item}</button>)}
      </div>
      <div role="tabpanel" aria-label={tab} className="space-y-1">
        {tab === 'Targets' && <>
          {toggle('origins', 'Object origins')}{toggle('vertices', 'Visible vertices')}{toggle('midpoints', 'Visible edge midpoints')}
        </>}
        {tab === 'Grid' && <>
          {toggle('grid', 'Grid')}
          <ModelNumber label={`Grid step (${measurement.unit})`} value={fromModelMeters(settings.gridStepMeters ?? measurement.gridBaseMeters, measurement)}
            min={fromModelMeters(.0001, measurement)} max={fromModelMeters(1000, measurement)}
            onChange={value => setNumber('gridStepMeters', toModelMeters(value, measurement))} />
          <p className="text-slate-400">The cursor marks a captured grid point on the work plane.</p>
        </>}
        {tab === 'Options' && <>
          <ModelNumber label="Snap radius (px)" min={2} max={64} step={1} value={settings.radiusPx ?? 10} onChange={value => setNumber('radiusPx', value)} />
          {toggle('angle', 'Snap rotation')}
          <ModelNumber label="Angle step (°)" min={1} max={180} step={1} value={settings.angleDegrees ?? 15} onChange={value => setNumber('angleDegrees', value)} />
          {toggle('scale', 'Snap scale')}
          <ModelNumber label="Scale step (%)" min={1} max={100} step={1} value={settings.scalePercent ?? 5} onChange={value => setNumber('scalePercent', value)} />
        </>}
      </div>
      <button type="button" className="rounded border border-slate-600 px-2 py-1.5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-300"
        onClick={() => onChange(defaultModelSnap)}>Reset Snap settings</button>
    </fieldset>
  </details>
}
