'use client'
import { WorkbenchWindow } from '@/components/dock/WorkbenchWindow'
import ScrubInput from '@/components/inputs/ScrubInput'
import { helperLabels, pixelsPerUnit, type HelperKind, type MeasurementUnit } from '@/lib/geometry/guides/ViewportMeasurement'
import type { ViewportHelperController } from './useViewportHelpers'

const button = 'rounded border border-slate-600 p-1.5 hover:border-sky-400 focus-visible:outline focus-visible:outline-sky-300 disabled:opacity-40'

/** Measurement tools stay open while the canvas collects placement points. */
export function ViewportHelpersWindow({ tool }: { tool: ViewportHelperController }) {
  const { calibration, kind } = tool
  const scale = pixelsPerUnit(calibration)
  const guidance = !kind ? '' : kind === 'tangent' ? 'Click an origin outside the selected curve.' :
    kind === 'angle' ? 'Click first ray, vertex, and second ray.' :
    kind === 'radius' || kind === 'diameter' ? 'Click the center, then a point on the circle.' :
    kind === 'box' ? 'Click two opposite corners.' : kind === 'distance' ? 'Click both endpoints.' : 'Click a position.'
  return <WorkbenchWindow id="viewport-helpers" label="Viewport Helpers" title="Viewport Helpers" icon="⌖"
    onClose={() => { tool.cancel(); tool.setOpen(false) }}>
    <div className="space-y-3 text-xs">
      <div className="grid grid-cols-2 gap-2">
        <label className="grid gap-1">Units<select className={button + ' bg-slate-900'} value={calibration.unit} disabled={tool.blocked}
          onChange={event => tool.calibrate({ ...calibration, unit: event.target.value as MeasurementUnit })}>
          <option value="px">Pixels</option><option value="cm">Centimeters</option><option value="in">Inches</option>
        </select></label>
        <div>Pixels per inch<ScrubInput fieldLabel="Pixels per inch" disabled={tool.blocked} min={1} max={100000}
          value={calibration.pixelsPerInch} resetValue={96} onChange={pixelsPerInch => tool.calibrate({ ...calibration, pixelsPerInch })} /></div>
      </div>
      <div className="flex flex-wrap gap-1.5" aria-label="Helper tools">
        {(Object.entries(helperLabels) as [HelperKind, string][]).map(([id, name]) => <button key={id} type="button" aria-pressed={kind === id}
          disabled={tool.blocked} className={button + ' aria-pressed:bg-blue-700'} onClick={() => kind === id ? tool.cancel() : tool.start(id)}>{name}</button>)}
      </div>
      {(guidance || tool.message) && <p role="status" className="text-amber-200">{tool.message || guidance}</p>}
      {tool.helpers.map((helper, index) => {
        const [a, b] = helper.points
        const disabled = tool.blocked || helper.locked
        const move = (axis: 'x' | 'y', coordinate: number) => {
          const delta = coordinate * scale - a[axis]
          tool.update({ ...helper, points: helper.points.map(point => ({ ...point, [axis]: point[axis] + delta })) })
        }
        return <fieldset key={helper.id} className="min-w-0 space-y-2 rounded border border-slate-700 p-2">
          <legend className="px-1">{helperLabels[helper.kind]} {index + 1}</legend>
          <div className="grid grid-cols-2 gap-2">
            <div>X ({calibration.unit})<ScrubInput fieldLabel={`Helper ${index + 1} X`} value={a.x / scale} disabled={disabled} onChange={x => move('x', x)} /></div>
            <div>Y ({calibration.unit})<ScrubInput fieldLabel={`Helper ${index + 1} Y`} value={a.y / scale} disabled={disabled} onChange={y => move('y', y)} /></div>
          </div>
          {helper.kind === 'box' && <div className="grid grid-cols-2 gap-2">
            <div>Width ({calibration.unit})<ScrubInput fieldLabel="Helper box width" min={0.001} value={Math.abs(b.x - a.x) / scale} disabled={disabled}
              onChange={width => tool.update({ ...helper, points: [a, { ...b, x: a.x + width * scale }] })} /></div>
            <div>Height ({calibration.unit})<ScrubInput fieldLabel="Helper box height" min={0.001} value={Math.abs(b.y - a.y) / scale} disabled={disabled}
              onChange={height => tool.update({ ...helper, points: [a, { ...b, y: a.y + height * scale }] })} /></div>
          </div>}
          <div className="flex gap-2">
            <label><input type="checkbox" checked={!!helper.locked} disabled={tool.blocked}
              onChange={event => tool.update({ ...helper, locked: event.target.checked })} /> Lock</label>
            <label><input type="checkbox" checked={!!helper.hidden} disabled={tool.blocked}
              onChange={event => tool.update({ ...helper, hidden: event.target.checked })} /> Hide</label>
            <button type="button" disabled={tool.blocked} aria-label={`Remove helper ${index + 1}`} className="ml-auto text-rose-300"
              onClick={() => tool.remove(helper.id)}>Remove</button>
          </div>
        </fieldset>
      })}
    </div>
  </WorkbenchWindow>
}
