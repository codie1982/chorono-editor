'use client'
import { ModelExtrudeControls } from './ModelExtrudeControls'
import type { useFaceExtrude } from './useFaceExtrude'
import type { usePolyEditTools } from './usePolyEditTools'
import { ModelPolyToolControls } from './ModelPolyToolControls'
import { triangulateMesh } from '@/lib/model3d/modeling/poly/meshTriangulation'
import { evaluatePolyObject, objectMeshSnapshot } from '@/lib/model3d/modeling/poly/editableMesh'
import type { PrimitiveObject } from '@/lib/model3d/modeling/poly/primitiveSource'
import { meshBorderEdges, meshElements, type MeshSnapshot } from '@/lib/model3d/modeling/poly/meshSnapshot'
import type { PolyEditSelection, PolySelectionMode } from '@/lib/model3d/modeling/poly/editSelection'
import { formatModelLength, fromModelMeters, modelMeasurement, type ModelMeasurementSettings } from '@/lib/model3d/measurement/modelMeasurement'
import type { Model3DData } from '@/lib/model3d/types'

const modes: readonly [PolySelectionMode, string][] = [['vertex', 'Vertex'], ['edge', 'Edge'], ['polygon', 'Face'], ['border', 'Border'], ['element', 'Element'], ['object', 'Object']]

/** View-local component selection and explicit editable-base conversion.
 * Measurements consume the same logical mesh as picking and raster output. */
export function ModelEditPolyPanel({ data, object, selection, onMode, onExit, onFaceMaterial, onConvert, onXray, extrusion, polyTools }: {
  extrusion: ReturnType<typeof useFaceExtrude>; polyTools: ReturnType<typeof usePolyEditTools>; data: Model3DData; object: PrimitiveObject; selection: PolyEditSelection
  onMode(mode: PolySelectionMode): void; onExit(): void
  onConvert(): void; onXray(value: boolean): void; onFaceMaterial(id: string): void
}) {
  const active = extrusion.active || polyTools.active
  const display = (polyTools.data ?? extrusion.data)?.modeling?.objects.find(item => item.id === object.id) ?? object
  const mesh = objectMeshSnapshot(display), measure = modelMeasurement(data), elements = meshElements(mesh)
  const count = selection.mode === 'object' ? 1 : selection.mode === 'element'
    ? elements.filter(island => island.some(id => selection.ids.includes(id))).length : selection.ids.length
  const noun = selection.mode === 'vertex' ? count === 1 ? 'vertex' : 'vertices'
    : selection.mode === 'border' ? count === 1 ? 'border edge' : 'border edges'
      : `${selection.mode === 'polygon' ? 'face' : selection.mode}${count === 1 ? '' : 's'}`
  return <section className="space-y-3 text-xs text-slate-200" aria-label="Mesh selection">
    <div className="flex items-center justify-between gap-2"><h3 className="font-semibold text-slate-100">Mesh Selection</h3>
      <button type="button" className="min-h-7 rounded border border-slate-600 bg-slate-800 px-2 hover:bg-slate-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-300" onClick={onExit}>Exit Edit Mode</button></div>
    {!object.editableMesh && !active && <button type="button" className="min-h-7 rounded border border-slate-600 px-2 hover:bg-slate-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-300" onClick={onConvert}>Convert to Editable Mesh</button>}
    <p>{object.editableMesh ? 'Editable Mesh' : 'Parametric source'}</p>
    <label className="flex items-center gap-2"><input type="checkbox" disabled={active} checked={selection.xray ?? false} onChange={event => onXray(event.target.checked)} />X-Ray selection</label>
    <label className="flex items-center justify-between gap-2">Component type
      <select disabled={active} className="min-h-7 rounded border border-slate-600 bg-slate-800 px-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-300"
        value={selection.mode} onChange={event => onMode(event.target.value as PolySelectionMode)}>
        {modes.map(([mode, label]) => <option key={mode} value={mode}>{label}</option>)}
      </select>
    </label>
    <div className="rounded border border-slate-700 bg-[#101b2d] p-2">
      <p role="status" className="font-medium text-sky-200">{count} {noun} selected</p>
      {count === 1 && selection.mode !== 'object' && <p className="mt-1 text-slate-300" aria-label="Selected component properties">
        {selection.mode === 'element' ? `${selection.ids.length} faces in connected element`
          : selection.ids.length === 1 ? describeComponent(mesh, selection.mode, selection.ids[0], measure)
            : `${selection.ids.length} edges in boundary loop`}
      </p>}
    </div>
    <ModelExtrudeControls data={data} tool={extrusion} eligible={!polyTools.active && selection.mode === 'polygon' && selection.ids.length === 1} />
    <ModelPolyToolControls data={data} selection={selection} tool={polyTools} disabled={extrusion.active} />
    {selection.mode === 'polygon' && selection.ids.length > 0 && !active
      && <FaceMaterialControls data={data} object={object} faceIds={selection.ids} onAssign={onFaceMaterial} />}
    <h4 className="border-t border-slate-700 pt-3 font-semibold text-slate-100">Mesh Topology</h4>
    <dl className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-2 tabular-nums text-slate-300">
      <dt>Vertices</dt><dd>{mesh.vertices.length}</dd>
      <dt>Edges</dt><dd>{mesh.edges.length}</dd>
      <dt>Faces</dt><dd>{mesh.faces.length}</dd>
      <dt>Border edges</dt><dd>{meshBorderEdges(mesh).length}</dd>
      <dt>Connected elements</dt><dd>{elements.length}</dd>
    </dl>
    <p className="text-slate-400">Object-local measurements · {measure.unit} / {measure.unit}²</p>
  </section>
}

/** Show the selected faces' active local slots and assign a scene asset or
 * the object's implicit surface without changing the component selection. */
function FaceMaterialControls({ data, object, faceIds, onAssign }: {
  data: Model3DData; object: PrimitiveObject; faceIds: readonly string[]; onAssign(id: string): void
}) {
  const assets = data.modeling?.materials
  const faceSlots = evaluatePolyObject(object).faceSlots
  const slots = new Set(faceIds.map(id => faceSlots[id] ?? 'base'))
  const [slot] = Array.from(slots)
  const materialId = object.materialSlots?.[slot]
  const name = slots.size > 1 ? 'Multiple materials' : assets?.[materialId ?? '']?.name ?? 'Object surface'
  return <fieldset className="grid gap-2 border-t border-slate-700 pt-2">
    <legend className="font-semibold">Face material</legend>
    <p aria-label="Current face material" className="text-slate-300">{name}</p>
    <select aria-label="Assign face material" value="" onChange={event => onAssign(event.target.value)}
      className="min-h-7 rounded border border-slate-600 bg-slate-800 px-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-300">
      <option value="" disabled>Assign material…</option>
      <option value="base">Object surface</option>
      {Object.entries(assets ?? {}).map(([id, asset]) => <option key={id} value={id}>{asset.name}</option>)}
    </select>
    <button type="button" onClick={() => onAssign('new')}
      className="min-h-7 rounded border border-slate-600 bg-slate-800 px-2 hover:bg-slate-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-300">New face material</button>
  </fieldset>
}

/** Read-only local-metre component measurement; never mutates the source. */
function describeComponent(mesh: MeshSnapshot, mode: PolySelectionMode, id: string, measure: ModelMeasurementSettings): string {
  const length = (metres: number) => formatModelLength(metres, measure)
  const position = (vertexId: string) => mesh.vertices.find(vertex => vertex.id === vertexId)!.position
  const distance = (a: string, b: string) => {
    const p = position(a), q = position(b); return Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z)
  }
  if (mode === 'vertex') {
    const p = position(id); return `${id} · X ${length(p.x)}, Y ${length(p.y)}, Z ${length(p.z)}`
  }
  if (mode === 'edge' || mode === 'border') {
    const edge = mesh.edges.find(value => value.id === id); return edge ? `${id} · length ${length(distance(...edge.vertices))}` : ''
  }
  if (mode === 'polygon' || mode === 'element') {
    const face = mesh.faces.find(value => value.id === id)
    if (!face) return ''
    let area = 0
    for (const triangle of triangulateMesh(mesh).filter(triangle => triangle.faceId === id)) {
      const [a, b, c] = triangle.corners.map(corner => position(corner.vertexId))
      const u = [b.x - a.x, b.y - a.y, b.z - a.z], v = [c.x - a.x, c.y - a.y, c.z - a.z]
      area += Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) / 2
    }
    const squareUnits = area * fromModelMeters(1, measure) ** 2
    return `${id} · area ${Number(squareUnits.toFixed(4))} ${measure.unit}²`
  }
  return id
}
