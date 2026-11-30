'use client'
import { useRef } from 'react'
import { edgeSelectionActions, type EdgeSelectionAction } from '@/lib/model3d/modeling/poly/edgeSelection'
import { ModelExtrudeControls } from './ModelExtrudeControls'
import type { useFaceExtrude } from './useFaceExtrude'
import type { usePolyEditTools } from './usePolyEditTools'
import { ModelPolyToolControls } from './ModelPolyToolControls'
import { meshModeShortcuts } from '@/lib/model3d/modeling/poly/editModeShortcuts'
import { ModelMeshModeButtons } from './ModelMeshModeButtons'
import { meshSelectAllLabels, meshSelectionActions, meshToolsForSelection, type MeshSelectionCommand, type MeshTool } from './modelMeshTools'
import { ModelNumber } from './ModelNumber'
import { triangulateMesh } from '@/lib/model3d/modeling/poly/meshTriangulation'
import { evaluatePolyObject, objectMeshSnapshot } from '@/lib/model3d/modeling/poly/editableMesh'
import type { PrimitiveObject } from '@/lib/model3d/modeling/poly/primitiveSource'
import { meshBorderEdges, meshElements, type MeshSnapshot } from '@/lib/model3d/modeling/poly/meshSnapshot'
import { polySelectionStepActions, supportsPolySelectionStep, type PolyEditSelection, type PolySelectionMode,
  type PolySelectionStepAction } from '@/lib/model3d/modeling/poly/editSelection'
import type { PolyVertexSelectionMatch } from '@/lib/model3d/modeling/poly/polySelectionQueries'
import { formatModelLength, fromModelMeters, modelMeasurement, type ModelMeasurementSettings } from '@/lib/model3d/measurement/modelMeasurement'
import type { Model3DData } from '@/lib/model3d/types'

import type { FaceMaterialAction } from './modelingToolSections'
import styles from './ModelMeshInspector.module.css'

const OBJECT_SURFACE = '@surface'

/** View-local component selection and explicit editable-base conversion.
 * Measurements consume the same logical mesh as picking and raster output. */
export function ModelEditPolyPanel({ data, object, selection, onMode, onEdgePattern, onSelectionStep, onExit, onFaceMaterial, onConvert, onXray,
  onIgnoreBackfacing, onTool, onSelectAll, onClear, extrusion, polyTools, selectionQueries }: {
  extrusion: ReturnType<typeof useFaceExtrude>; polyTools: ReturnType<typeof usePolyEditTools>; data: Model3DData; object: PrimitiveObject; selection: PolyEditSelection
  onMode(mode: PolySelectionMode): void; onEdgePattern(action: EdgeSelectionAction): void; onExit(): void
  onSelectionStep(action: PolySelectionStepAction): void
  onConvert(): void; onXray(value: boolean): void; onFaceMaterial(action: FaceMaterialAction): void
  onIgnoreBackfacing(value: boolean): void
  onTool(tool: MeshTool): void; onSelectAll(): void; onClear(): void
  selectionQueries: {
    vertexMatch: PolyVertexSelectionMatch; onVertexMatch(value: PolyVertexSelectionMatch): void
    faceAngle: number; onFaceAngle(value: number): void
    onCommand(command: MeshSelectionCommand): void
  }
}) {
  const inspector = useRef<HTMLElement>(null)
  const active = extrusion.active || polyTools.active
  const display = (polyTools.data ?? extrusion.data)?.modeling?.objects.find(item => item.id === object.id) ?? object
  const mesh = objectMeshSnapshot(display), measure = modelMeasurement(data), elements = meshElements(mesh), border = meshBorderEdges(mesh)
  const count = selection.mode === 'object' ? 1 : selection.mode === 'element'
    ? elements.filter(island => island.some(id => selection.ids.includes(id))).length : selection.ids.length
  const noun = selection.mode === 'vertex' ? count === 1 ? 'vertex' : 'vertices'
    : selection.mode === 'border' ? count === 1 ? 'border edge' : 'border edges'
      : `${selection.mode === 'polygon' ? 'face' : selection.mode}${count === 1 ? '' : 's'}`
  const modeLabel = meshModeShortcuts.find(item => item.mode === selection.mode)?.label ?? 'Object'
  const commands = meshToolsForSelection(selection)
  const queries = meshSelectionActions(selection.mode, count > 0, selection.mode !== 'border' || border.length > 0)
  /** Conversion removes the Vertex buttons. Move focus to the selected
   * component mode button, which stays mounted across the conversion. */
  const runQuery = (id: MeshSelectionCommand) => {
    selectionQueries.onCommand(id)
    if (id !== 'edges-by-vertex' && id !== 'faces-by-vertex') return
    const mode = id === 'edges-by-vertex' ? 'edge' : 'polygon'
    inspector.current?.querySelector<HTMLButtonElement>(`[data-mesh-component="${mode}"]`)?.focus({ preventScroll: true })
  }
  const selectionHint = selection.mode === 'border' ? border.length ? 'Select an open edge to select its boundary.' : 'This mesh has no open boundaries.'
    : selection.mode === 'element' ? 'Select a face to select its connected element.'
      : commands.find(tool => tool.disabled)?.hint
  return <section ref={inspector} className={styles.inspector} aria-label="Mesh selection">
    <div className={styles.row}>
      <p className={styles.muted}>{object.editableMesh ? 'Editable Mesh' : 'Parametric source'}</p>
      <button type="button" className={styles.button} disabled={active} onClick={onExit}>Exit Edit Mode</button>
    </div>
    <div className={styles.card}>
      <ModelMeshModeButtons mode={selection.mode} onMode={onMode} disabled={active} className={styles.modeButtons} label="Component type" />
      <div className={styles.row}>
        <p role="status" aria-atomic="true" className={styles.heading}>{count} {noun} selected</p>
        <label className={styles.actions}>
          <input type="checkbox" disabled={active} checked={selection.xray ?? false} onChange={event => onXray(event.target.checked)} />
          X-Ray selection
        </label>
      </div>
      {selection.mode !== 'object' && <label className={styles.actions}>
        <input type="checkbox" disabled={active} checked={selection.ignoreBackfacing ?? false}
          onChange={event => onIgnoreBackfacing(event.target.checked)} />
        Ignore Backfacing
      </label>}
      {count === 1 && selection.mode !== 'object' && <p className={styles.muted} aria-label="Selected component properties">
        {selection.mode === 'element' ? `${selection.ids.length} faces in connected element`
          : selection.ids.length === 1 ? describeComponent(mesh, selection.mode, selection.ids[0], measure)
            : `${selection.ids.length} edges in boundary loop`}
      </p>}
      <dl className={styles.stats} aria-label="Mesh topology">
        <div><dt>Vertices</dt><dd>{mesh.vertices.length}</dd></div>
        <div><dt>Edges</dt><dd>{mesh.edges.length}</dd></div>
        <div><dt>Faces</dt><dd>{mesh.faces.length}</dd></div>
      </dl>
    </div>
    {selection.mode === 'edge' && <section className={styles.toolArea} aria-label="Edge selection tools">
      <h3 className={styles.heading}>Edge selection</h3>
      {!count && <p className={styles.muted}>Select a starting edge.</p>}
      <div className={styles.actions}>
        {edgeSelectionActions.map(({ id, label, description }) => <button key={id} type="button" className={styles.button}
          disabled={active || !count} title={description} onClick={() => onEdgePattern(id)}>{label}</button>)}
      </div>
    </section>}
    <section className={styles.toolArea} aria-label={`${modeLabel} tools`}>
      <h3 className={styles.heading}>{modeLabel} tools</h3>
      {extrusion.active && <ModelExtrudeControls data={data} tool={extrusion} />}
      {polyTools.active && <ModelPolyToolControls data={data} tool={polyTools} />}
      {!active && <>
        {selectionHint && <p className={styles.muted}>{selectionHint}</p>}
        <div className={styles.actions}>
          {commands.map(({ tool, label, disabled, hint }) => <button type="button" key={tool} className={styles.button}
            disabled={disabled} title={disabled ? hint : undefined} onClick={() => onTool(tool)}>{label}</button>)}
        </div>
        {selection.mode !== 'object' && <div className={styles.actions}>
          <button type="button" className={styles.button} disabled={selection.mode === 'border' && !border.length}
            onClick={onSelectAll}>{meshSelectAllLabels[selection.mode]}</button>
          <button type="button" className={styles.button} disabled={!selection.ids.length} onClick={onClear}>Clear component selection</button>
          {supportsPolySelectionStep(selection.mode) && polySelectionStepActions.map(({ id, label }) =>
            <button key={id} type="button" className={styles.button} disabled={!selection.ids.length}
              onClick={() => onSelectionStep(id)}>{label}</button>)}
        </div>}
        {selection.mode === 'vertex' && <label className={styles.row}>Vertex match
          <select className={styles.select} value={selectionQueries.vertexMatch}
            onChange={event => selectionQueries.onVertexMatch(event.target.value === 'all' ? 'all' : 'any')}>
            <option value="any">Any vertex</option><option value="all">All vertices</option>
          </select>
        </label>}
        {selection.mode === 'polygon' && <ModelNumber label="Face angle (°)" value={selectionQueries.faceAngle}
          onChange={selectionQueries.onFaceAngle} step={1} min={0} max={180} />}
        {!!queries.length && <div className={styles.actions}>
          {queries.map(({ id, label, disabled }) => <button key={id} type="button" className={styles.button}
            disabled={disabled} onClick={() => runQuery(id)}>{label}</button>)}
        </div>}
      </>}
    </section>
    {selection.mode === 'polygon' && selection.ids.length > 0 && !active
      && <FaceMaterialControls data={data} object={object} faceIds={selection.ids} onAssign={onFaceMaterial} />}
    <details className={styles.details}>
      <summary>Topology details</summary>
      <dl className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1 tabular-nums">
        <dt>Border edges</dt><dd>{border.length}</dd>
        <dt>Connected elements</dt><dd>{elements.length}</dd>
      </dl>
      <p className={styles.muted}>Object-local measurements · {measure.unit} / {measure.unit}²</p>
    </details>
    {!object.editableMesh && !active && <button type="button" className={styles.button} onClick={onConvert}>Convert to Editable Mesh</button>}
  </section>
}

/** Show the selected faces' active local slots and assign a scene asset or
 * the object's implicit surface without changing the component selection. */
function FaceMaterialControls({ data, object, faceIds, onAssign }: {
  data: Model3DData; object: PrimitiveObject; faceIds: readonly string[]; onAssign(action: FaceMaterialAction): void
}) {
  const assets = data.modeling?.materials
  const faceSlots = evaluatePolyObject(object).faceSlots
  const slots = new Set(faceIds.map(id => faceSlots[id] ?? 'base'))
  const [slot] = Array.from(slots)
  const materialId = object.materialSlots?.[slot]
  const name = slots.size > 1 ? 'Multiple materials' : assets?.[materialId ?? '']?.name ?? 'Object surface'
  return <fieldset className={styles.settings}>
    <legend className="font-semibold">Face material</legend>
    <p aria-label="Current face material" className="text-slate-300">{name}</p>
    <select aria-label="Assign face material" value="" onChange={event => {
      const id = event.target.value
      onAssign(id === OBJECT_SURFACE ? { kind: 'surface' } : { kind: 'assign', id })
    }}
      className={styles.select}>
      <option value="" disabled>Assign material…</option>
      <option value={OBJECT_SURFACE}>Object surface</option>
      {Object.entries(assets ?? {}).map(([id, asset]) => <option key={id} value={id}>{asset.name}</option>)}
    </select>
    <button type="button" onClick={() => onAssign({ kind: 'new' })}
      className={styles.button}>New face material</button>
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
