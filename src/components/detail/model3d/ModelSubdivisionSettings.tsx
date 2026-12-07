import type { PrimitiveObject } from '@/lib/model3d/modeling/poly/primitiveSource'
import type { PolyEditSelection } from '@/lib/model3d/modeling/poly/editSelection'
import { evaluatePolyObject } from '@/lib/model3d/modeling/poly/evaluatePolyObject'
import { topologyFingerprint } from '@/lib/model3d/modeling/stack/contracts'
import { polyModifierRecords } from '@/lib/model3d/modeling/stack/polyStackSource'
import { defaultSubdivisionSettings, subdivisionFieldLimits, type SubdivisionSettings } from '@/lib/model3d/modeling/stack/SubdivisionModifier'
import type { usePolyStackEditor } from './usePolyStackEditor'
import { ModelNumber } from './ModelNumber'

const button = 'min-h-7 rounded border border-slate-600 px-2 hover:bg-slate-700 disabled:opacity-40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-300'

/** M16 controls share the existing transactional numerical preview. Creases
 * target stage-input edges with an explicit topology binding, never output
 * indices. Level 0 exposes those input edges for component capture; all/clear
 * also work at refined levels. Optional higher render levels refine viewport
 * UV/material output attributes; limit projects positions, not analytic normals. */
export function ModelSubdivisionSettings({ object, id, settings, selection, tool, part }: {
  object: PrimitiveObject; id: string; settings: Readonly<Record<string, unknown>>; selection: PolyEditSelection | null; tool: ReturnType<typeof usePolyStackEditor>; part?: 'levels' | 'creases'
}) {
  const value = settings as SubdivisionSettings
  const patch = (changed: Readonly<Record<string, unknown>>) => tool.update({ kind: 'update', id, settings: { ...settings, ...changed } })
  const capture = (all: boolean) => {
    try {
      const mesh = evaluatePolyObject(object, polyModifierRecords(object).findIndex(record => record.id === id)).mesh
      const inputFingerprint = topologyFingerprint(mesh)
      if (!all && (!selection || !['edge', 'border'].includes(selection.mode) || selection.sourceFingerprint !== inputFingerprint))
        throw new Error('Set Levels to 0 and select input edges before capturing creases.')
      const edgeIds = all ? mesh.edges.map(edge => edge.id) : selection!.ids
      tool.execute({ kind: 'update', id, settings: { edgeIds, inputFingerprint } })
    } catch (error) { tool.reportError(error) }
  }
  return <>
    {part !== 'creases' && <>
    <p>Catmull–Clark · separate render refinement requires the enabled stack tail.</p>
    <ModelNumber label="Levels" value={value.levels} {...subdivisionFieldLimits.levels} resetValue={defaultSubdivisionSettings.levels}
      onChange={levels => patch(value.renderLevels !== undefined && value.renderLevels < levels ? { levels, renderLevels: levels } : { levels })} />
    <label className="flex gap-2"><input type="checkbox" checked={value.renderLevels !== undefined} onChange={event => patch({ renderLevels: event.target.checked ? value.levels : undefined })} />Separate render Levels</label>
    {value.renderLevels !== undefined && <ModelNumber label="Render Levels" value={value.renderLevels} {...subdivisionFieldLimits.levels} min={value.levels} resetValue={value.levels} onChange={renderLevels => patch({ renderLevels })} />}
    <label className="flex items-center justify-between gap-2">Surface
      <select aria-label="Subdivision surface" className={`${button} bg-slate-800`} value={value.surface ?? 'cage'} onChange={event => patch({ surface: event.target.value })}>
        <option value="cage">Refined cage</option><option value="limit">Limit vertices</option>
      </select>
    </label>
    {value.surface === 'limit' && <p>Quad limit positions · mesh normals · finite creases must decay.</p>}
    <label className="flex items-center justify-between gap-2">Boundary
      <select aria-label="Subdivision boundary" className={`${button} bg-slate-800`} value={value.boundary} onChange={event => patch({ boundary: event.target.value })}>
        <option value="edgeOnly">Smooth boundary</option><option value="edgeAndCorner">Keep boundary corners</option>
      </select>
    </label>
    <p>UV interpolation: linear, seams preserved</p>
    </>}
    {part !== 'levels' && <>
    <ModelNumber label="Crease sharpness (0–10)" value={value.crease} {...subdivisionFieldLimits.crease} resetValue={defaultSubdivisionSettings.crease} onChange={crease => patch({ crease })} />
    <p>{value.edgeIds.length} input edges · sharpness decays by 1 per level; 10 stays sharp.</p>
    <div className="flex flex-wrap gap-2">
      <button type="button" className={button} disabled={tool.active || !selection?.ids.length || !['edge', 'border'].includes(selection.mode)} onClick={() => capture(false)}>Capture crease edges</button>
      <button type="button" className={button} disabled={tool.active} onClick={() => capture(true)}>Crease all input edges</button>
      <button type="button" className={button} disabled={tool.active || !value.edgeIds.length} onClick={() => tool.execute({ kind: 'update', id, settings: { edgeIds: [], inputFingerprint: '' } })}>Clear crease edges</button>
    </div>
    <p className="text-slate-400">Use Levels 0 to select input edges. Creases apply after increasing Levels.</p>
    </>}
  </>
}
