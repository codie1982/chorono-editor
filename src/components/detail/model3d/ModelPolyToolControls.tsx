import type { Model3DData } from '@/lib/model3d/types'
import { modelMeasurement, fromModelMeters, toModelMeters } from '@/lib/model3d/measurement/modelMeasurement'
import type { usePolyEditTools } from './usePolyEditTools'
import type { MeshElementAvailability } from './modelMeshTools'
import styles from './ModelMeshInspector.module.css'
import { ModelEditPreviewActions } from './ModelEditPreviewActions'
import { ModelNumber } from './ModelNumber'
import { MAX_EDGE_CONNECTIONS, MAX_EDGE_FILLET_SEGMENTS, MAX_FACE_CAP_SCALE, MIN_FACE_CAP_SCALE } from '@/lib/model3d/modeling/poly/editPolySource'

const previewNames = {
  'inset-face': 'Inset', 'target-weld': 'Target Weld', 'dissolve-edge': 'Dissolve', 'connect-edges': 'Connect',
  'chamfer-edges': 'Chamfer', 'fillet-edges': 'Fillet', 'extrude-boundary': 'Extrude', 'cap-border': 'Cap Border', 'bevel-face': 'Bevel',
  bridge: 'Bridge', 'attach-object': 'Attach Mesh', 'detach-element': 'Detach Elements',
}
const directions = [
  { id: 'normal', label: 'Automatic normal' }, { id: 'x', label: 'Local X' },
  { id: 'y', label: 'Local Y' }, { id: 'z', label: 'Local Z' },
] as const

/** Show only the active tool’s inputs and explicit commit. Geometry distances
 * convert at the inspector boundary; the preview command uses local metres. */
export function ModelPolyToolControls({ data, tool, attachSources = [] }: {
  data: Model3DData; tool: ReturnType<typeof usePolyEditTools>; attachSources?: MeshElementAvailability['attachSources']
}) {
  const request = tool.value?.request
  if (!request) return null
  const name = previewNames[request.kind], measure = modelMeasurement(data)
  const from = (value: number) => fromModelMeters(value, measure)
  const to = (value: number) => toModelMeters(value, measure)
  const legacy = request.kind === 'inset-face' || request.kind === 'target-weld' || request.kind === 'dissolve-edge'
  return <section aria-label="Edit Poly tools" className={styles.toolArea}>
    <h4 className={styles.heading}>{name} preview</h4>
    <div className={styles.toolArea} data-mesh-preview-fields>
      {request.kind === 'inset-face' && <ModelNumber label="Inset distance" unit={measure.unit}
        value={from(request.parameters.distance)} onChange={distance => tool.updateRequest({ ...request, parameters: { distance: to(distance) } })} />}
      {request.kind === 'chamfer-edges' && <ModelNumber label="Width" unit={measure.unit} min={0}
        value={from(request.parameters.width)} onChange={width => tool.updateRequest({ ...request, parameters: { width: to(width) } })} />}
      {request.kind === 'extrude-boundary' && <ModelNumber label="Distance" unit={measure.unit}
        value={from(request.parameters.distance)}
        onChange={distance => tool.updateRequest({ ...request, parameters: { ...request.parameters, distance: to(distance) } })} />}
      {request.kind === 'bevel-face' && <ModelNumber label="Height" unit={measure.unit}
        value={from(request.parameters.distance)}
        onChange={distance => tool.updateRequest({ ...request, parameters: { ...request.parameters, distance: to(distance) } })} />}
      {request.kind === 'bevel-face' && <ModelNumber label="Cap scale" min={MIN_FACE_CAP_SCALE} max={MAX_FACE_CAP_SCALE} step={.01} resetValue={1}
        value={request.parameters.capScale ?? 1} onChange={capScale => tool.updateRequest({ ...request, parameters: { ...request.parameters, capScale } })} />}
      {request.kind === 'connect-edges' && <ModelNumber label="Connections" min={1} max={MAX_EDGE_CONNECTIONS} step={1} integer
        value={request.parameters.count ?? 1} onChange={count => tool.updateRequest({ ...request, parameters: { count } })} />}
      {request.kind === 'fillet-edges' && <ModelNumber label="Radius" unit={measure.unit} min={0}
        value={from(request.parameters.radius)} onChange={radius => tool.updateRequest({ ...request, parameters: { ...request.parameters, radius: to(radius) } })} />}
      {request.kind === 'fillet-edges' && <ModelNumber label="Segments" min={2} max={MAX_EDGE_FILLET_SEGMENTS} step={1} integer
        value={request.parameters.segments} onChange={segments => tool.updateRequest({ ...request, parameters: { ...request.parameters, segments } })} />}
      {request.kind === 'extrude-boundary' && <label className={styles.row}>Direction
        <select className={styles.select} value={request.parameters.direction} onChange={event => {
          const direction = directions.find(option => option.id === event.target.value)?.id
          if (direction) tool.updateRequest({ ...request, parameters: { ...request.parameters, direction } })
        }}>{directions.map(option => <option key={option.id} value={option.id}>{option.label}</option>)}</select>
      </label>}
      {request.kind === 'bridge' && request.mode !== 'edge' && <ModelNumber label="Twist (steps)" value={request.parameters.twist}
        min={-256} max={256} step={1} integer onChange={twist => tool.updateRequest({ ...request, parameters: { twist } })} />}
      {request.kind === 'attach-object' && <label className={styles.row}>Mesh to attach
        <select className={styles.select} value={request.sourceId} onChange={event => tool.updateRequest({ ...request, sourceId: event.target.value })}>
          <option value="" disabled>Choose a mesh…</option>
          {attachSources.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
        </select>
      </label>}
      {request.kind === 'target-weld' && <p>{request.selectionIds[0]} → {request.selectionIds[1]} · target survives</p>}
      {request.kind === 'attach-object' && <p className={styles.muted}>Bakes both modifier stacks and incorporates the source mesh into this object.</p>}
      {request.kind === 'detach-element' && <p className={styles.muted}>Bakes the modifier stack and creates a separate mesh from the selected elements.</p>}
    </div>
    <ModelEditPreviewActions toolName={legacy ? 'Edit Poly' : name} error={tool.error}
      disabled={!legacy && !tool.hasChange} commit={tool.commit} cancel={tool.cancel} />
  </section>
}
