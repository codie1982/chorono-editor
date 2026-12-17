import type { Layer, FollowPath } from '@/lib/types'
import { motionSourcePredicate } from '@/lib/path/followPathSource'
import { withFollowPathOrientation } from '@/lib/path/followPathOrientation'
import { CheckboxControl, SelectControl } from '../inputs/NativeFieldControls'
import ScrubInput from '../inputs/ScrubInput'

type Props = {
  layer: Layer
  layers: readonly Layer[]
  picking?: boolean
  onDraw?(layerId: string): void
  onEdit?(sourceId: string): void
  onPick?(layerId: string): void
  onAssign?(layerId: string, pathId: string): void
  onChange(value?: FollowPath): void
}

/** Edit a binding without changing the guide. The command owns key seeding
 * and cycle checks. A temporarily invalid SVG keeps its link during editing.
 * Offsets are scene pixels, independent of the transform tool's axes. */
export function FollowPathControls({ layer, layers, picking, onPick, onDraw, onEdit, onAssign, onChange }: Props) {
  const current = layer.followPath
  const id = current?.pathLayerId
  const sources = layers.filter(motionSourcePredicate(layers, layer.id))
  const missing = id && !sources.some(item => item.id === id)
  const locked = !!(layer.locked || layer.frozen || layer.instanceOf)
  const label = 'text-[11px] text-slate-300'
  const button = 'min-h-7 rounded border border-slate-600 hover:border-sky-400 aria-pressed:bg-blue-700 disabled:opacity-40'
  return <fieldset className="grid gap-2 min-w-0 text-xs text-slate-200" disabled={locked}>
    <span className={label}>Path layer</span>
    <div className="flex gap-1">
      <SelectControl aria-label="Motion path layer" className="flex-1" value={id ?? ''}
        onChange={event => {
          const pathLayerId = event.currentTarget.value
          if (!pathLayerId) onChange(undefined)
          else if (onAssign) onAssign(layer.id, pathLayerId)
          else onChange({ ...current, pathLayerId, attachment: 'pivot', progress: current?.progress ?? 0 })
        }}>
        <option value="">(none)</option>
        {missing && <option disabled value={id}>Unavailable path</option>}
        {sources.map(source => <option key={source.id} value={source.id}>{source.name}</option>)}
      </SelectControl>
      {onPick && <button type="button" aria-label="Pick motion path on canvas" title="Pick motion path on canvas"
        aria-pressed={!!picking} className={button + ' min-w-8 grid place-items-center'}
        onClick={() => onPick(layer.id)}>
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" aria-hidden="true">
          <circle cx="8" cy="8" r="5" /><path d="M8 0v5m0 6v5M0 8h5m6 0h5" />
        </svg>
      </button>}
    </div>
    <div className="flex flex-wrap gap-1">
      {onDraw && <button type="button" className={button + ' px-2'} onClick={() => onDraw(layer.id)}>Draw New Path</button>}
      {onEdit && id && <button type="button" className={button + ' px-2'} disabled={!layers.some(source => source.id === id)}
        onClick={() => onEdit(id)}>Edit Path</button>}
      {id && <button type="button" className={button + ' px-2'} onClick={() => onChange(undefined)}>Unlink</button>}
    </div>
    {missing ? <p role="status">Check the source layer and its path geometry.</p> :
      !sources.length && <p className={label}>Draw a path with two or more points, or add a spline or Path Stroke.</p>}
    {current && id && <>
      {current.attachment !== 'pivot' && <button type="button" className={button}
        onClick={() => onChange({ ...current, attachment: 'pivot' })}>Align pivot to path</button>}
      <span className={label}>Progress (0–1)</span>
      <ScrubInput propertyPath="followPath.progress" fieldLabel="Follow progress" value={current.progress ?? 0}
        min={0} max={1} step={0.01} resetValue={0} onChange={progress => onChange({ ...current, progress })} />
      <p className={label}>Move the progress keys in the timeline to retime the motion.</p>
      <div className="grid grid-cols-2 gap-2">
        {(['offsetX', 'offsetY'] as const).map(field => {
          const name = 'Offset ' + field.slice(-1) + ' (px)'
          return <div key={field} className="grid min-w-0 gap-1"><span className={label}>{name}</span>
            <ScrubInput propertyPath={'followPath.' + field} fieldLabel={name}
              value={current[field] ?? 0} step={1} resetValue={0}
              onChange={value => onChange({ ...current, [field]: value })} />
          </div>
        })}
      </div>
      <label className="flex gap-2 items-center"><CheckboxControl checked={!!current.orientToPath}
        onChange={e => onChange(withFollowPathOrientation(current, { orientToPath: e.currentTarget.checked }))} />
        Orient to Path</label>
      <label className="flex gap-2 items-center"><CheckboxControl checked={!!current.orientToNormal}
        onChange={e => onChange(withFollowPathOrientation(current, { orientToNormal: e.currentTarget.checked }))} />
        Use path normal (−90°)</label>
      {current.orientToPath && <>
        <span className={label}>Rotation offset (°)</span>
        <ScrubInput propertyPath="followPath.rotationOffset" fieldLabel="Follow rotation offset" value={current.rotationOffset ?? 0}
          step={1} resetValue={0} onChange={rotationOffset => onChange({ ...current, rotationOffset })} />
      </>}
      <span className={label}>Perpendicular offset (px)</span>
      <ScrubInput propertyPath="followPath.perpendicularOffset" fieldLabel="Follow perpendicular offset"
        value={current.perpendicularOffset ?? 0} step={1} resetValue={0}
        onChange={perpendicularOffset => onChange({ ...current, perpendicularOffset })} />
    </>}
  </fieldset>
}
