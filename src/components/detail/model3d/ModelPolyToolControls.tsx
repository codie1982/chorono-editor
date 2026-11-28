import type { Model3DData } from '@/lib/model3d/types'
import type { PolyEditSelection } from '@/lib/model3d/modeling/poly/editSelection'
import { modelMeasurement, fromModelMeters, toModelMeters } from '@/lib/model3d/measurement/modelMeasurement'
import type { usePolyEditTools } from './usePolyEditTools'
import styles from './ModelMeshInspector.module.css'
import { ModelEditPreviewActions } from './ModelEditPreviewActions'
import { ModelNumber } from './ModelNumber'

/** Selection-aware Q1-D controls, sharing preview/commit/cancel behavior with
 * Extrude. Target Weld explicitly identifies the two selected vertex IDs in
 * click order. Invalid geometry never enables Commit; distance converts once
 * at the display boundary. No UI-only source mutations or implicit cleanups. */
export function ModelPolyToolControls({ data, selection, tool }: { data: Model3DData; selection: PolyEditSelection; tool: ReturnType<typeof usePolyEditTools> }) {
  const request = tool.value?.request, measure = modelMeasurement(data)
  return <section aria-label="Edit Poly tools" className={styles.toolArea}>
    {tool.active && request ? <>
      <h4 className={styles.heading}>{request.kind === 'inset-face' ? 'Inset' : request.kind === 'target-weld' ? 'Target Weld' : 'Dissolve'} preview</h4>
      {request.kind === 'inset-face' && <ModelNumber label={`Inset distance (${measure.unit})`} value={fromModelMeters(request.parameters.distance, measure)} onChange={distance => tool.updateDistance(toModelMeters(distance, measure))} />}
      {request.kind === 'target-weld' && <p>{request.selectionIds[0]} → {request.selectionIds[1]} · target survives</p>}
      <ModelEditPreviewActions toolName="Edit Poly" error={tool.error} commit={tool.commit} cancel={tool.cancel} />
    </> : <>
      {selection.mode === 'polygon' && <button type="button" className={styles.button} disabled={selection.ids.length !== 1} onClick={() => tool.start('inset-face')}>Inset face</button>}
      {selection.mode === 'edge' && <button type="button" className={styles.button} disabled={selection.ids.length !== 1} onClick={() => tool.start('dissolve-edge')}>Dissolve edge</button>}
      {selection.mode === 'vertex' && <button type="button" className={styles.button} disabled={selection.ids.length !== 2} onClick={() => tool.start('target-weld')}>Target Weld</button>}
      {selection.mode === 'vertex' && selection.ids.length === 2 && <p>Source {selection.ids[0]} → target {selection.ids[1]} (last selected)</p>}
    </>}
  </section>
}
