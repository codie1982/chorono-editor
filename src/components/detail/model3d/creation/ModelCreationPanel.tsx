import ColorInput from '@/components/inputs/ColorInput'
import { DEFAULT_PRIMITIVE_RADIAL_SEGMENTS, MIN_PRIMITIVE_RADIAL_SEGMENTS, MAX_PRIMITIVE_RADIAL_SEGMENTS } from '@/lib/model3d/modeling/poly/primitiveSegments'
import { ModelNumber } from '../ModelNumber'
import { Vector3 } from 'three'
import type { useModelCreation } from './useModelCreation'
import { constructionFrame } from '@/lib/model3d/modeling/creation/constructionGeometry'
import { creationDimensions } from '@/lib/model3d/modeling/creation/creationSource'
import { fromModelMeters, toModelMeters, type ModelMeasurementSettings } from '@/lib/model3d/measurement/modelMeasurement'

/** Accessible stage instructions and exact scene-unit alternatives to pointer
 * dimensions. Numeric edits affect the same runtime draft and final command. */
export function ModelCreationPanel({ tool, measurement, onNumeric }: { tool: ReturnType<typeof useModelCreation>; measurement: ModelMeasurementSettings; onNumeric(): void }) {
  if (!tool.kind) return null
  const d = tool.draft, dims = d && creationDimensions(d), solid = ['box', 'cylinder', 'cone'].includes(tool.kind)
  const rectangular = tool.kind === 'box' || tool.kind === 'plane' || tool.kind === 'rectangle'
  const radialMesh = tool.kind === 'sphere' || tool.kind === 'cylinder' || tool.kind === 'cone'
  const fields: Record<string, number> = d && dims ? d.kind === 'box' || d.kind === 'plane' || d.kind === 'rectangle' ? { Width: dims.width, Depth: dims.depth, ...(solid ? { Height: d.height } : {}) }
    : { Radius: dims.radius, ...(solid ? { Height: d.height } : d.kind === 'ellipse' ? { 'Second radius': d.secondRadius } : {}) } : {}
  const update = (label: string, amount: number) => {
    if (!d || !Number.isFinite(amount)) return
    const value = toModelMeters(amount, measurement), f = constructionFrame(d.plane)
    if (label === 'Height') { tool.publish({ ...d, height: value }); return }
    if (label === 'Second radius') { tool.publish({ ...d, secondRadius: value }); return }
    const delta = new Vector3(d.end.x - d.start.x, d.end.y - d.start.y, d.end.z - d.start.z)
    if (label === 'Radius') { if (delta.length() < 1e-9) delta.copy(f.u); delta.setLength(Math.max(0, value)) }
    else { const axis = label === 'Width' ? f.u : f.v, before = delta.dot(axis); delta.addScaledVector(axis, (before < 0 ? -value : value) - before) }
    tool.publish({ ...d, end: { x: d.start.x + delta.x, y: d.start.y + delta.y, z: d.start.z + delta.z } })
  }
  return <section aria-label="3D creation" className="absolute left-2 top-2 z-30 max-h-[calc(100%-16px)] max-w-80 overflow-auto rounded border border-sky-600 bg-[#101b2d]/95 p-3 text-xs text-slate-100 shadow-lg">
    <div className="mb-2 flex items-center gap-3"><strong className="capitalize">Create {tool.kind}</strong><label>Plane <select aria-label="Creation plane" value={tool.plane} disabled={!!d}
      className="rounded bg-slate-800" onChange={e => tool.setPlane(e.target.value as 'xy' | 'xz' | 'yz')}><option value="xy">XY · height Z</option><option value="xz">XZ · height Y</option><option value="yz">YZ · height X</option></select></label></div>
    <p role="status">{!d ? 'Drag on the construction plane.' : tool.stage === 'base' ? tool.kind === 'ellipse' ? 'Drag the first axis; release to set it.' : 'Drag the base; release to set it.'
      : tool.kind === 'ellipse' ? 'Move to set the second radius; click to finish.' : 'Move to set height; click to finish. In a top view, move vertically.'}</p>
    {(!d || tool.stage === 'base') && <p className="mt-1 text-slate-400">{rectangular
      ? '⌘ Square · Shift Draw from center' : 'The first point is the center.'}</p>}
    <div className="mt-2 space-y-2 border-t border-slate-700 pt-2">
      <div className="space-y-1"><span>Preview wire color</span>
        <ColorInput fieldLabel="Preview wire color" value={tool.wireColor} onChange={tool.setWireColor} />
      </div>
      {radialMesh && <ModelNumber label="Radial segments" integer value={tool.radialSegments} step={1}
        min={MIN_PRIMITIVE_RADIAL_SEGMENTS} max={MAX_PRIMITIVE_RADIAL_SEGMENTS} resetValue={DEFAULT_PRIMITIVE_RADIAL_SEGMENTS}
        onChange={count => tool.setRadialSegments(Math.round(count))} />}
    </div>
    {!!d && <p className="mt-2 text-slate-400">Dimensions · {measurement.unit}</p>}
    {Object.entries(fields).map(([label, value]) => <ModelNumber key={label} label={`Creation ${label.toLowerCase()}`} value={fromModelMeters(value, measurement)} step={.1} onChange={amount => update(label, amount)} />)}
    {tool.error && <p role="alert" className="mt-2 text-amber-300">{tool.error}</p>}
    <div className="mt-3 flex gap-2"><button type="button" className="rounded bg-sky-800 px-2 py-1" onClick={d ? tool.advance : onNumeric}>{!d ? 'Numeric creation' : tool.stage === 'base' && (solid || tool.kind === 'ellipse') ? 'Set base' : 'Create object'}</button>
      <button type="button" className="rounded border border-slate-600 px-2 py-1" onClick={() => tool.cancel()}>Cancel · Esc</button></div>
  </section>
}
