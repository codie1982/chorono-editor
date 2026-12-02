'use client'
import styles from './ViewportHelpersPanel.module.css'
import ScrubInput from '@/components/inputs/ScrubInput'
import { helperLabels, pixelsPerUnit, type HelperKind, type MeasurementUnit } from '@/lib/geometry/guides/ViewportMeasurement'
import type { ViewportHelperController } from './useViewportHelpers'

const button = styles.control

/** Dock body for measurements. The canvas owns the controller and source edits;
 * tab, floating and native window hosts supply chrome without duplicating state. */
export function ViewportHelpersPanel({ tool }: { tool: ViewportHelperController }) {
  const { calibration, kind } = tool
  const scale = pixelsPerUnit(calibration)
  const guidance = !kind ? '' : kind === 'tangent' ? 'Click an origin outside the selected curve.' :
    kind === 'angle' ? 'Click first ray, vertex, and second ray.' :
    kind === 'radius' || kind === 'diameter' ? 'Click the center, then a point on the circle.' :
    kind === 'box' ? 'Click two opposite corners.' : kind === 'distance' ? 'Click both endpoints.' : 'Click a position.'
  return <section aria-label="Viewport Helpers" className={styles.panel}>
      <fieldset className={styles.group}>
        <legend>Measurement settings</legend>
      <div className={styles.settings}>
        <label className="grid gap-1">Units<select className={button} value={calibration.unit} disabled={tool.blocked}
          onChange={event => tool.calibrate({ ...calibration, unit: event.target.value as MeasurementUnit })}>
          <option value="px">Pixels</option><option value="cm">Centimeters</option><option value="in">Inches</option>
        </select></label>
        <div>Pixels per inch<ScrubInput fieldLabel="Pixels per inch" disabled={tool.blocked} min={1} max={100000}
          value={calibration.pixelsPerInch} resetValue={96} onChange={pixelsPerInch => tool.calibrate({ ...calibration, pixelsPerInch })} /></div>
      </div>
      </fieldset>
      <fieldset className={styles.group}>
        <legend>Place a helper</legend>
      <div className={styles.tools} role="group" aria-label="Helper tools">
        {(Object.entries(helperLabels) as [HelperKind, string][]).map(([id, name]) => <button key={id} type="button" aria-pressed={kind === id}
          disabled={tool.blocked} className={button} onClick={() => kind === id ? tool.cancel() : tool.start(id)}>{name}</button>)}
      </div>
      <p role="status" className={styles.status}>{tool.message || guidance || 'Choose a tool, then click in the viewport.'}</p>
      {kind && <button type="button" className={button} onClick={tool.cancel}>Cancel placement</button>}
      </fieldset>
      <div className={styles.heading}>Saved helpers <span>{tool.helpers.length}</span></div>
      {!tool.helpers.length && <p className={styles.empty}>No helpers yet. Measurements stay with the scene and can be edited here.</p>}
      {tool.helpers.map((helper, index) => {
        const [a, b] = helper.points
        const disabled = tool.blocked || helper.locked
        const move = (axis: 'x' | 'y', coordinate: number) => {
          const delta = coordinate * scale - a[axis]
          tool.update({ ...helper, points: helper.points.map(point => ({ ...point, [axis]: point[axis] + delta })) })
        }
        return <fieldset key={helper.id} className={styles.group + ' space-y-2'}>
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
  </section>
}
