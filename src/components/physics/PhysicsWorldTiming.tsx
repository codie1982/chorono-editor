import ScrubInput from '@/components/inputs/ScrubInput'
import { SelectControl } from '@/components/inputs/NativeFieldControls'
import type { Timeline } from '@/lib/types'
import type { PhysicsWorldSettings } from '@/lib/types/physics'
import { inputClass, labelClass, PhysicsFieldset } from './PhysicsFormControls'

const numericFields = [
  { field: 'startTimeMs', label: 'Start (ms)', min: 0 },
  { field: 'durationMs', label: 'Duration (ms)', min: 1 },
  { field: 'stepHz', label: 'Solver step (Hz)', min: 1, max: 1000, integer: true },
  { field: 'sampleFps', label: 'Bake samples (FPS)', min: 1, max: 240, integer: true },
  { field: 'pixelsPerMeter', label: 'Pixels per metre', min: 0.001 },
  { field: 'gravityX', label: 'Gravity X (m/s²)' },
  { field: 'gravityY', label: 'Gravity Y (m/s²)' },
] as const

/** Edits saved world time and units, independent of the held preview. A
 * missing Timeline remains explicit. Selecting another one commits one edit
 * with a range bounded to that Timeline.
 */
export function PhysicsWorldTiming({ settings, timelines, onChange }: {
  readonly settings: PhysicsWorldSettings
  readonly timelines: readonly Timeline[]
  onChange(settings: PhysicsWorldSettings): void
}) {
  const timeline = timelines.find(item => item.id === settings.timelineId)
  return <PhysicsFieldset title="World & Sampling">
    <label className={labelClass}>Timeline
      <SelectControl aria-label="Physics target timeline" className={inputClass} value={settings.timelineId}
        onChange={event => {
          const next = timelines.find(item => item.id === event.target.value)
          if (next) onChange({ ...settings, timelineId: next.id, startTimeMs: 0, durationMs: Math.max(1, next.durationMs) })
        }}>
        {!timeline && <option value={settings.timelineId} disabled>{settings.timelineId ? 'Missing Timeline' : 'Choose a Timeline'}</option>}
        {timelines.map(item => <option key={item.id} value={item.id}>{item.id} · {item.durationMs} ms</option>)}
      </SelectControl>
    </label>
    <div className="grid grid-cols-2 gap-2">
      {numericFields.map(({ field, label, ...bounds }) => <label key={field} className={labelClass}>{label}
        <ScrubInput value={settings[field]} fieldLabel={label} {...bounds}
          step={'integer' in bounds ? 1 : 0.01} onChange={value => onChange({ ...settings, [field]: value })} />
      </label>)}
    </div>
  </PhysicsFieldset>
}
