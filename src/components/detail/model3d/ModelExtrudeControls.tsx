'use client'
import styles from './ModelMeshInspector.module.css'
import { ModelEditPreviewActions } from './ModelEditPreviewActions'
import { ModelNumber } from './ModelNumber'
import { fromModelMeters, modelMeasurement, toModelMeters } from '@/lib/model3d/measurement/modelMeasurement'
import type { Model3DData } from '@/lib/model3d/types'
import type { useFaceExtrude } from './useFaceExtrude'

type Extrude = ReturnType<typeof useFaceExtrude>

/** Show the supported single-face tool and its explicit preview/commit state.
 * Distance uses the scene display unit, converted once to local metres. */
export function ModelExtrudeControls({ data, tool, eligible }: { data: Model3DData; tool: Extrude; eligible: boolean }) {
  const measurement = modelMeasurement(data)
  return <section aria-label="Face Extrude" className={styles.toolArea}>
    {tool.active ? <>
      <h4 className={styles.heading}>Extrude preview</h4>
      <ModelNumber label={`Distance (${measurement.unit})`} value={fromModelMeters(tool.distance, measurement)}
        onChange={value => tool.update(toModelMeters(value, measurement))} />
      <ModelEditPreviewActions toolName="Extrude" error={tool.error} commit={tool.commit} cancel={tool.cancel} />
    </> : <button type="button" disabled={!eligible} title={eligible ? 'Extrude along the face normal' : 'Select one convex planar face'}
      onClick={tool.start} className={styles.button}>Extrude face</button>}
  </section>
}
