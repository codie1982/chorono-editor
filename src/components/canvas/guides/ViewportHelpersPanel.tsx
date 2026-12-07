'use client'
import styles from './ViewportHelpersPanel.module.css'
import ScrubInput from '@/components/inputs/ScrubInput'
import ColorInput from '@/components/inputs/ColorInput'
import { CheckboxControl, SelectControl } from '@/components/inputs/NativeFieldControls'
import { defaultViewportHelperColor, helperLabels, pixelsPerUnit, type HelperKind, type MeasurementUnit } from '@/lib/geometry/guides/ViewportMeasurement'
import { helperPlacementInstructions, type ViewportHelperController } from './useViewportHelpers'
import { isPhysicsHelperKind } from '@/lib/geometry/guides/physicsHelper'
import { PhysicsHelperControls } from './PhysicsHelperControls'

const button = styles.control

/** Dock body for measurements. The canvas owns the controller and source edits;
 * tab, floating and native window hosts supply chrome without duplicating state. */
export function ViewportHelpersPanel({ tool }: { tool: ViewportHelperController }) {
  const { calibration, kind } = tool
  const scale = pixelsPerUnit(calibration)
  const guidance = kind ? helperPlacementInstructions(kind) : ''
  const tools = (physics: boolean) => (Object.entries(helperLabels) as [HelperKind, string][])
    .filter(([id]) => isPhysicsHelperKind(id) === physics)
    .map(([id, name]) => <button key={id} type="button" aria-pressed={kind === id} disabled={tool.blocked}
      className={button} onClick={() => kind === id ? tool.cancel() : tool.start(id)}>{name}</button>)
  return <section aria-label="Viewport Helpers" className={styles.panel}>
      <fieldset className={styles.group}>
        <legend>Measurement settings</legend>
      <div className={styles.settings}>
        <label className="grid gap-1">Units<SelectControl className={button} value={calibration.unit} disabled={tool.blocked}
          onChange={event => tool.calibrate({ ...calibration, unit: event.target.value as MeasurementUnit })}>
          <option value="px">Pixels</option><option value="cm">Centimeters</option><option value="in">Inches</option>
        </SelectControl></label>
        <div>Pixels per inch<ScrubInput fieldLabel="Pixels per inch" disabled={tool.blocked} min={1} max={100000}
          value={calibration.pixelsPerInch} resetValue={96} onChange={pixelsPerInch => tool.calibrate({ ...calibration, pixelsPerInch })} /></div>
      </div>
      </fieldset>
      <fieldset className={styles.group}>
        <legend>Place a helper</legend>
      <div className={styles.tools} role="group" aria-label="Helper tools">{tools(false)}</div>
      <div className={styles.tools} role="group" aria-label="Physics helper tools">{tools(true)}</div>
      <p role="status" className={styles.status}>{tool.message || guidance || 'Choose a tool, then click in the viewport.'}</p>
      {kind && <button type="button" className={button} onClick={tool.cancel}>Cancel placement</button>}
      </fieldset>
      <div className={styles.heading}>Saved helpers <span>{tool.helpers.length}</span></div>
      {!tool.helpers.length && <p className={styles.empty}>No helpers yet. Measurements stay with the scene and can be edited here.</p>}
      {tool.helpers.map((helper, index) => {
        const [a, b] = helper.points
        const disabled = tool.blocked || !!helper.locked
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
          {(helper.kind === 'box' || helper.kind === 'ground' || helper.kind === 'collider' && !helper.physics?.layerId) && <div className="grid grid-cols-2 gap-2">
            <div>Width ({calibration.unit})<ScrubInput fieldLabel="Helper box width" min={0.001} value={Math.abs(b.x - a.x) / scale} disabled={disabled}
              onChange={width => tool.update({ ...helper, points: [a, { ...b, x: a.x + width * scale }] })} /></div>
            <div>Height ({calibration.unit})<ScrubInput fieldLabel="Helper box height" min={0.001} value={Math.abs(b.y - a.y) / scale} disabled={disabled}
              onChange={height => tool.update({ ...helper, points: [a, { ...b, y: a.y + height * scale }] })} /></div>
          </div>}
          {(helper.kind === 'circle' || helper.kind === 'radius' || helper.kind === 'diameter') && <div>Radius ({calibration.unit})
            <ScrubInput fieldLabel={`Helper ${index + 1} radius`} value={Math.hypot(b.x - a.x, b.y - a.y) / scale}
              min={0.001} disabled={disabled} onChange={radius => {
                const heading = Math.atan2(b.y - a.y, b.x - a.x)
                tool.update({ ...helper, points: [a, { x: a.x + Math.cos(heading) * radius * scale, y: a.y + Math.sin(heading) * radius * scale }] })
              }} /></div>}
          {isPhysicsHelperKind(helper.kind) && <>
            <PhysicsHelperControls helper={helper} layers={tool.layers} disabled={disabled} onChange={tool.update} />
            <p className="text-gray-400">{[tool.helperUsage.physics.has(helper.id) ? 'Physics Scene' : '',
              tool.helperUsage.particles.has(helper.id) ? 'Particles' : ''].filter(Boolean).join(' · ') || 'Unassigned'}</p>
          </>}
          <div>Color<ColorInput fieldLabel={`Helper ${index + 1} color`} value={helper.color ?? defaultViewportHelperColor}
            disabled={tool.blocked} onChange={color => tool.update({ ...helper, color })} /></div>
          <div className="flex gap-2">
            <label><CheckboxControl checked={!!helper.locked} disabled={tool.blocked}
              onChange={event => tool.update({ ...helper, locked: event.target.checked })} /> Lock</label>
            <label><CheckboxControl checked={!!helper.hidden} disabled={tool.blocked}
              onChange={event => tool.update({ ...helper, hidden: event.target.checked })} /> Hide</label>
            <button type="button" disabled={tool.blocked} aria-label={`Remove helper ${index + 1}`} className="ml-auto text-rose-300"
              onClick={() => tool.remove(helper.id)}>Remove</button>
          </div>
        </fieldset>
      })}
  </section>
}
