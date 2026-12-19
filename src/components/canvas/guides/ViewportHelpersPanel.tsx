'use client'
import styles from './ViewportHelpersPanel.module.css'
import ScrubInput from '@/components/inputs/ScrubInput'
import ColorInput from '@/components/inputs/ColorInput'
import { HelperCoordinates } from './HelperCoordinates'
import { menuCommandIcon } from '@/components/desktop/menus/DesktopMenuIcons'
import { defaultViewportHelperColor, helperCategories, helperLabels, helperToolLabels, pixelsPerUnit } from '@/lib/geometry/guides/ViewportMeasurement'
import { helperPlacementInstructions, type ViewportHelperController } from './useViewportHelpers'
import { isPhysicsHelperKind } from '@/lib/geometry/guides/physicsHelper'
import { PhysicsHelperControls } from './PhysicsHelperControls'
import { helperName } from '@/lib/geometry/guides/ViewportMeasurement'
import { AnnotationControls } from './AnnotationControls'
import { CheckboxControl, SelectControl } from '@/components/inputs/NativeFieldControls'

const button = styles.control

/** Dock body for measurements. The canvas owns the controller and source edits;
 * tab, floating and native window hosts supply chrome without duplicating state. */
export function ViewportHelpersPanel({ tool }: { tool: ViewportHelperController }) {
  const { calibration, kind } = tool
  const scale = pixelsPerUnit(calibration)
  const guidance = kind ? helperPlacementInstructions(kind) : ''
  const selected = tool.selection?.selected ?? []
  const color = selected[0]?.color ?? defaultViewportHelperColor
  const mixed = selected.some(helper => (helper.color ?? defaultViewportHelperColor) !== color)
  return <section aria-label="Viewport Helpers" className={styles.panel}>
      <fieldset className={styles.group}>
        <legend>Place a helper</legend>
      {helperCategories.map(group => <details key={group.title} className={styles.category} open>
        <summary>{group.title}</summary>
        <div className={styles.tools} role="group" aria-label={group.title}>
          {group.kinds.map(id => <button key={id} type="button" aria-pressed={kind === id} disabled={tool.blocked}
            className={button} title={helperPlacementInstructions(id)} onClick={() => kind === id ? tool.cancel() : tool.start(id)}>
            {menuCommandIcon('Create', 'Helpers', { id: 'helper:' + id, label: helperToolLabels[id] })}
            <span>{helperToolLabels[id]}</span>
          </button>)}
        </div>
      </details>)}
      {kind==='point' && <div className="my-2 grid gap-2">
        <label className="grid gap-1">Point mode
          <SelectControl value={tool.pointMode} onChange={e=>tool.setPointMode(e.target.value as typeof tool.pointMode)}>
            <option value="free">Free</option><option value="center">Center</option><option value="midpoint">Midpoint</option>
            <option value="intersection">Intersection</option><option value="tangent">Tangent</option>
            <option value="perpendicular">Perpendicular</option><option value="nearest">Nearest</option>
            <option value="percentage">Point on Path</option>
          </SelectControl>
        </label>
        {tool.pointMode==='tangent' && <label><CheckboxControl checked={tool.tangentLine}
          onChange={()=>tool.setTangentLine(!tool.tangentLine)} /> Create tangent line instead</label>}
        {tool.pointMode==='percentage' && <div>Path length (%)
          <ScrubInput fieldLabel="Path percentage" min={0} max={100} value={tool.fraction*100}
            resetValue={50} onChange={v=>tool.setFraction(v/100)}/></div>}
      </div>}
      <p role="status" className={styles.status}>{tool.message || tool.instructions || guidance || 'Choose a tool, then click in the viewport.'}</p>
      {kind && <button type="button" className={button} onClick={tool.cancel}>Cancel placement</button>}
      </fieldset>
      {selected.length > 1 && <fieldset key={selected.map(item => item.id).join(':')} className={styles.group}>
        <legend>{selected.length} helpers selected</legend>
        <span>{mixed ? 'Color · Mixed' : 'Color'}</span>
        <ColorInput fieldLabel="Selected helper color" value={color}
          disabled={tool.blocked || selected.every(row => row.locked)}
          onChange={value => tool.selection?.apply({ kind: 'color', value })} />
      </fieldset>}
      {selected.length === 1 && selected.map(helper => {
        const index = tool.helpers.indexOf(helper)
        const [a, b] = helper.points
        const disabled = tool.blocked || !!helper.locked || !!helper.link
        return <fieldset key={helper.id} className={styles.group + ' space-y-2'}>
          <legend className="px-1">{helperName(helper, index)}</legend>
          {helper.name && <p>{helperLabels[helper.kind]}</p>}
          <AnnotationControls helper={helper} disabled={disabled} onChange={tool.update} />
          {tool.selection && <HelperCoordinates state={tool.selection} helper={helper} disabled={disabled} />}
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
            disabled={disabled} onChange={color => tool.update({ ...helper, color })} /></div>
        </fieldset>
      })}
  </section>
}
