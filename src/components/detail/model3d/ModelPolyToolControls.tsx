import type { Model3DData } from '@/lib/model3d/types'
import { modelMeasurement, fromModelMeters, toModelMeters } from '@/lib/model3d/measurement/modelMeasurement'
import type { usePolyEditTools } from './usePolyEditTools'
import styles from './ModelMeshInspector.module.css'
import { ModelEditPreviewActions } from './ModelEditPreviewActions'
import { ModelNumber } from './ModelNumber'

/** Selection-aware Q1-D controls, sharing preview/commit/cancel behavior with
 * Extrude. Target Weld explicitly identifies the two selected vertex IDs in
 * click order. Invalid geometry never enables Commit; distance converts once
 * at the display boundary. No UI-only source mutations or implicit cleanups. */
export function ModelPolyToolControls({ data, tool }: { data: Model3DData; tool: ReturnType<typeof usePolyEditTools> }) {
  const request = tool.value?.request, measure = modelMeasurement(data)
  if (!request) return null
  return <section aria-label="Edit Poly tools" className={styles.toolArea}>
    <h4 className={styles.heading}>{request.kind === 'inset-face' ? 'Inset' : request.kind === 'target-weld' ? 'Target Weld' : 'Dissolve'} preview</h4>
    {request.kind === 'inset-face' && <ModelNumber label={`Inset distance (${measure.unit})`} value={fromModelMeters(request.parameters.distance, measure)} onChange={distance => tool.updateDistance(toModelMeters(distance, measure))} />}
    {request.kind === 'target-weld' && <p>{request.selectionIds[0]} → {request.selectionIds[1]} · target survives</p>}
    <ModelEditPreviewActions toolName="Edit Poly" error={tool.error} commit={tool.commit} cancel={tool.cancel} />
  </section>
}
