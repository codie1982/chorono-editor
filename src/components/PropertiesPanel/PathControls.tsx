import type { Layer, PathShapeType } from '@/lib/types'
import { DEFAULT_PATH_STROKE, newPathStrokeData } from '@/lib/defaults'
import { canEditPathPoints, EDITABLE_PATH_HELP, getEditablePath, withEditedPath } from '@/lib/path/editablePath'
import { togglePathClosed, reversePath } from '@/lib/path/pathOps'
import { CheckboxControl, SelectControl } from '../inputs/NativeFieldControls'

type Props = {
  layer: Layer
  editing?: boolean
  onEdit?(active: boolean): void
  onChange(next: Layer): void
}

/** A new, empty Pen layer may start with a stroke preset instead of a first
 * point. Never replace drawn contours, move the layer, or allocate a second
 * identity. The regular inspector owns each preset's stroke and trim. */
export function PathControls({ layer, onChange, editing, onEdit }: Props) {
  const path = getEditablePath(layer)
  const locked = !!(layer.locked || layer.frozen || layer.instanceOf || layer.hidden)
  const button = 'min-h-7 px-2 rounded border border-slate-600 hover:border-sky-400 disabled:opacity-40'
  const editable = canEditPathPoints(layer, true)
  return <fieldset disabled={locked} className="min-w-0 grid gap-2 text-xs text-slate-200">
    {layer.type === 'path' && path?.anchors.length === 0 && <label className="flex gap-2 items-center">
      Start with
      <SelectControl value="pen" className="flex-1" onChange={event => {
        const shapeType = event.currentTarget.value as PathShapeType | 'pen'
        if (shapeType === 'pen' || layer.path?.anchors.length !== 0) return
        const data = newPathStrokeData(shapeType)
        data.stroke = { ...DEFAULT_PATH_STROKE, color: layer.style?.stroke?.color ?? '#60A5FA',
          width: layer.style?.stroke?.width ?? DEFAULT_PATH_STROKE.width }
        onChange({ ...layer, type: 'pathStroke', path: undefined, pathStroke: data,
          size: { width: data.path.width, height: data.path.height } })
        onEdit?.(shapeType === 'custom')
      }}>
        <option value="pen">Pen</option><option value="circle">Circle</option>
        <option value="ellipse">Ellipse</option><option value="rect">Rectangle</option>
        <option value="custom">Custom SVG</option>
      </SelectControl>
    </label>}
    <label className="flex items-center gap-2">
      <CheckboxControl checked={layer.pathRole === 'motion'}
        onChange={event => onChange({ ...layer, pathRole: event.currentTarget.checked ? 'motion' : 'visual' })} />
      Motion guide only
    </label>
    <p className="text-[11px] text-slate-400">Any path can guide motion. Guide-only paths stay out of playback and export.</p>
    {path && <div className="flex flex-wrap gap-1.5">
      {onEdit && <button type="button" className={button + ' bg-blue-700'} disabled={!editable}
        onClick={() => onEdit(!editing)}>{editing ? 'Done' : 'Draw / Edit points'}</button>}
      <button type="button" className={button} disabled={!editable || path.anchors.length < 2}
        onClick={() => onChange(withEditedPath(layer, togglePathClosed(path)))}>
        {path.closed ? 'Open path' : 'Close path'}
      </button>
      <button type="button" className={button} disabled={!editable || path.anchors.length < 2}
        onClick={() => onChange(withEditedPath(layer, reversePath(path)))}>Reverse</button>
    </div>}
    {editing && path && <p className="text-[11px] text-slate-300">
      Click to draw or drag for a curve. Click the first point to close. Shift selects more points or constrains a handle. Alt separates handles. Enter finishes.
    </p>}
    {!path && layer.pathStroke?.path.shapeType === 'custom' && <p role="status">{EDITABLE_PATH_HELP}</p>}
  </fieldset>
}
