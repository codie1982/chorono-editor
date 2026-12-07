'use client'

import { ModelNumber } from './ModelNumber'
import { defaultModelCursor, modelCursorSize, type ModelCursorPreferences } from './modelCursorPreferences'

/** Change the shared 3D cursor display without editing the document. */
export function ModelCursorControls({ settings, onChange }: { settings: ModelCursorPreferences; onChange(next: ModelCursorPreferences): void }) {
  const toggle = (label: string, field: 'contextual' | 'highlight' | 'snapMarks' | 'crosshair') =>
    <label className="flex items-center gap-2"><input type="checkbox" checked={settings[field]}
      onChange={event => onChange({ ...settings, [field]: event.target.checked })} />{label}</label>
  return <fieldset className="space-y-2 rounded border border-slate-700 p-2 text-xs">
    <legend className="px-1 font-semibold">Cursor</legend>
    {toggle('Contextual 3D cursors', 'contextual')}
    <ModelNumber label="Cursor size (px)" value={settings.size} min={modelCursorSize.min} max={modelCursorSize.max}
      integer step={1} disabled={!settings.contextual} onChange={size => onChange({ ...settings, size })} />
    {toggle('Highlight cursor targets', 'highlight')}
    {toggle('Show snap marks', 'snapMarks')}
    {toggle('Full-viewport crosshair', 'crosshair')}
    <button type="button" className="rounded border border-slate-600 px-2 py-1" onClick={() => onChange(defaultModelCursor)}>Reset cursor settings</button>
  </fieldset>
}
