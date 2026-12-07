'use client'

import { useState } from 'react'
import ScrubInput from '@/components/inputs/ScrubInput'
import type { TimelineSettings } from '@/lib/types'
import type { useDopeSheetAuthoring, DopeSheetMode } from './useDopeSheetAuthoring'

const action = 'rounded border border-slate-600 bg-slate-800 px-2 py-1 text-xs hover:bg-slate-700 focus-visible:outline-2 focus-visible:outline-cyan-300 disabled:opacity-45'

/** Shared explicit key, selected time block and controller range actions for scene and clip views.
 *  Numeric entry changes display units only; all domain edits retain sub-frame milliseconds. */
export function DopeSheetCommands({ tools, fps, settings, onSettings, durationMs, positioned, onPositioned }: {
  tools: ReturnType<typeof useDopeSheetAuthoring>; fps: number; settings: TimelineSettings
  onSettings(next: TimelineSettings): void; durationMs: number; positioned: boolean; onPositioned(show: boolean): void
}) {
  const { frames, setFrames } = tools
  const [offsetMs, setOffsetMs] = useState(1000 / fps)
  const [factor, setFactor] = useState(1)
  const [relative, setRelative] = useState(false)
  const [softMove, setSoftMove] = useState(false)
  const [radiusMs, setRadiusMs] = useState(500)
  const [falloff, setFalloff] = useState(2)
  const snapStepMs = settings.snapEnabled && settings.snapToFrame ? 1000 / fps : undefined
  const disabled = tools.locked || !tools.tracks.length
  const unit = frames ? 'frames' : 'ms', perUnit = frames ? 1000 / fps : 1
  const disabledKeys = disabled || !tools.selectedCount
  const interval = tools.range
  const modes: readonly [DopeSheetMode, string][] = [['keys', 'Edit Keys'], ['time', 'Edit Time'], ['ranges', 'Edit Ranges']]
  const timeInput = (label: string, ms: number, onChange: (value: number) => void, signed = false) =>
    <label className="flex items-center gap-1">{label}
      <span className="w-24"><ScrubInput fieldLabel={`${label} (${unit})`} value={Number((ms / perUnit).toFixed(6))}
        step={frames ? 1 : 10} min={signed ? -durationMs / perUnit : 0} max={durationMs / perUnit}
        onChange={value => onChange(value * perUnit)} /></span>
    </label>
  const scaleInput = <label className="flex items-center gap-1">Scale
    <span className="w-20"><ScrubInput fieldLabel="Timing scale factor" value={factor} step={0.1}
      min={tools.mode === 'time' ? 0.01 : -100} max={100} onChange={setFactor} /></span>
  </label>

  return <div className="shrink-0 border-b border-slate-700 px-2 py-1 text-xs text-slate-200">
    <div className="flex flex-wrap items-center gap-1.5" aria-label="Dope Sheet timing">
      <div role="group" aria-label="Dope Sheet edit mode" className="flex gap-1">
        {modes.map(([id, label]) => <button key={id} type="button" className={action}
          aria-pressed={tools.mode === id} data-active={tools.mode === id} onClick={() => tools.setMode(id)}>{label}</button>)}
      </div>
      <label className="flex items-center gap-1">Units
        <select aria-label="Dope Sheet time units" className={action} value={unit} onChange={event => setFrames(event.target.value === 'frames')}>
          <option value="frames">Frames</option><option value="ms">Milliseconds</option>
        </select>
      </label>
      <details className="relative">
        <summary className={action}>Snap Targets</summary>
        <div className="absolute z-30 min-w-32 rounded border border-slate-600 bg-slate-900 p-2 shadow-lg">
          {([['snapToFrame', 'Frame'], ['snapToGrid', 'Grid'], ['snapToKeyframes', 'Keys'], ['snapToMarkers', 'Markers']] as const)
            .map(([field, label]) => <label key={field} className="flex items-center gap-2">
              <input type="checkbox" checked={settings[field]} onChange={event => onSettings({ ...settings, [field]: event.target.checked })} />{label}
            </label>)}
        </div>
      </details>
      <span aria-live="polite" className="text-slate-300">{tools.tracks.length} channels · {tools.selectedCount} selected keys</span>
    </div>

    {tools.mode === 'keys' && <details className="mt-1">
      <summary className="cursor-pointer focus-visible:outline-2 focus-visible:outline-cyan-300">Key Actions</summary>
      <div className="mt-1 flex flex-wrap items-center gap-1.5">
        <button type="button" className={action} disabled={disabled} onClick={tools.addKey}>Add at Playhead</button>
        {timeInput('Offset', offsetMs, setOffsetMs, true)}
        <button type="button" className={action} disabled={disabledKeys} onClick={() => tools.editKeys('move', offsetMs, { snapStepMs, softMove: softMove ? { radiusMs, falloff } : undefined })}>Move</button>
        <button type="button" className={action} disabled={disabledKeys} onClick={() => tools.editKeys('slide', offsetMs, { snapStepMs })}>Slide</button>
        <button type="button" className={action} disabled={disabledKeys} onClick={() => tools.editKeys('duplicate', offsetMs, { snapStepMs })}>Duplicate</button>
        {scaleInput}
        <button type="button" className={action} disabled={disabledKeys} onClick={() => tools.editKeys('scale-keys', factor, { snapStepMs })}>Scale Keys</button>
        <button type="button" className={action} disabled={disabledKeys} onClick={() => tools.editKeys('align', 0)}>Align to Playhead</button>
        <button type="button" className={action} disabled={disabledKeys} onClick={tools.cut}>Cut Keys</button>
        <button type="button" className={action} disabled={disabledKeys} onClick={tools.copy}>Copy Keys</button>
        <button type="button" className={action} disabled={disabled || !tools.canPaste} onClick={tools.paste}>Paste Keys</button>
        <button type="button" className={action} disabled={disabledKeys} onClick={tools.remove}>Delete Keys</button>
        <label className="flex items-center gap-1" title="Influence neighboring keys when you use Move"><input type="checkbox" checked={softMove} onChange={event => setSoftMove(event.target.checked)} />Soft Select</label>
        {softMove && <>
          {timeInput('Influence range', Math.min(radiusMs, durationMs), value => setRadiusMs(Math.max(0.00001, value)))}
          <label className="flex items-center gap-1">Falloff
            <span className="w-20"><ScrubInput fieldLabel="Soft Selection falloff" value={falloff} min={0.1} max={10} step={0.1} onChange={setFalloff} /></span>
          </label>
        </>}
      </div>
    </details>}

    {tools.mode !== 'keys' && <div className="mt-1 flex flex-wrap items-center gap-1.5">
      {timeInput('Start', interval.startMs, startMs => tools.setRange({ ...interval, startMs }))}
      {timeInput('End', interval.endMs, endMs => tools.setRange({ ...interval, endMs }))}
      {tools.mode === 'time' ? <>
        <label className="flex items-center gap-1"><input type="checkbox" checked={!interval.excludeStart}
          onChange={event => tools.setRange({ ...interval, excludeStart: !event.target.checked })} />Include start</label>
        <label className="flex items-center gap-1"><input type="checkbox" checked={!interval.excludeEnd}
          onChange={event => tools.setRange({ ...interval, excludeEnd: !event.target.checked })} />Include end</label>
        <button type="button" className={action} disabled={disabled} onClick={tools.selectInTime}>Select Keys in Time</button>
        {(['insert-time', 'insert-hold', 'delete-time', 'reverse-time'] as const).map((kind, i) =>
          <button key={kind} type="button" className={action} disabled={disabled}
            onClick={() => tools.editTime(kind, factor)}>{['Insert Time', 'Insert Hold', 'Delete Time', 'Reverse Time'][i]}</button>)}
        {scaleInput}
        <button type="button" className={action} disabled={disabled} onClick={() => tools.editTime('scale-time', factor)}>Scale Time</button>
        <button type="button" className={action} disabled={disabled} onClick={() => tools.copyTime(true)}>Cut Time</button>
        <button type="button" className={action} disabled={disabled} onClick={() => tools.copyTime()}>Copy Time</button>
        <label className="flex items-center gap-1"><input type="checkbox" checked={relative}
          onChange={event => setRelative(event.target.checked)} />Relative values</label>
        <button type="button" className={action} disabled={disabled || !tools.timeCopied}
          onClick={() => tools.pasteTime(relative, false)}>Paste Time into Range</button>
        <button type="button" className={action} disabled={disabled || !tools.timeCopied}
          onClick={() => tools.pasteTime(relative, true)}>Insert Copied Time at Playhead</button>
      </> : <>
        <label className="flex items-center gap-1"><input type="checkbox" checked={positioned}
          onChange={event => onPositioned(event.target.checked)} />Position Ranges without moving keys</label>
        <button type="button" className={action} disabled={disabled}
          onClick={() => tools.editRange(positioned ? 'position-range' : 'move-range')}>Apply Range</button>
        <button type="button" className={action} disabled={disabled}
          onClick={() => tools.editRange('recouple-range')}>Recouple Ranges</button>
      </>}
    </div>}
    {tools.error && <p role="alert" className="mt-1 text-amber-300">{tools.error}</p>}
  </div>
}
