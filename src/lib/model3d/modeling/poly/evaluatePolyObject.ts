import type { PrimitiveObject } from './primitiveSource'
import { primitiveMeshGeneratorVersion, primitiveMeshSnapshot, type MeshSnapshot } from './meshSnapshot'
import { editableMeshSnapshot } from './editableMeshSource'
import { meshUvSource } from '../../uv/meshUvSource'
import { polyStackEvaluator } from '../stack/PolyStackEvaluator'
import { assertPolyStackSource, polyModifierRecords, type PolyStage } from '../stack/polyStackSource'

const transientViewportStages = new WeakMap<PrimitiveObject, PolyStage>()

/** Associate an isolated, already-evaluated viewport result with the exact
 * immutable temporary object that the worker evaluated. The caller owns that
 * object and must never publish it to source/history. Weak keys release the
 * stage after the panes relinquish their frame. Render and prefix queries
 * still run their own normal evaluations. */
export function rememberTransientViewportStage(object: PrimitiveObject, stage: PolyStage): void {
  transientViewportStages.set(object, stage)
}

/** Resolve the retained base, preserving the primitive generator namespace
 * across explicit Convert. Source records are borrowed without mutation. */
export function baseMeshSnapshot(object: PrimitiveObject): MeshSnapshot {
  if (!object.editableMesh) return primitiveMeshSnapshot(object.geometry)
  return { ...editableMeshSnapshot(object.editableMesh), generatorVersion: primitiveMeshGeneratorVersion(object.geometry), sourceKind: object.geometry.kind } as MeshSnapshot
}

/** Evaluate the ordered 3D stack, adapting legacy M48 on read. stopBefore
 * inspects a source-to-output prefix for Select capture/Apply Through. Results
 * carry corner UVs, material slots and a hard vertex mask. Missing topology
 * fails with Needs Rebind; position-only changes replay against stable IDs.
 * Borrowed immutable CPU results use bounded checkpoints, without GPU ownership. */
export function evaluatePolyObject(object: PrimitiveObject, stopBefore?: number, quality: 'viewport' | 'render' = 'viewport'): PolyStage {
  if (stopBefore === undefined && quality === 'viewport') {
    const stage = transientViewportStages.get(object)
    if (stage) return stage
  }
  assertPolyStackSource(object)
  const records = polyModifierRecords(object)
  if (!records.some(record => record.enabled && record.type === 'subdivision' && record.settings.renderLevels !== undefined && record.settings.renderLevels !== record.settings.levels)) quality = 'viewport'
  // The first separate-resolution profile refines only the enabled tail.
  // Earlier topology-bound selection/edit/skin records keep one input domain.
  const last = records.findLastIndex(record => record.enabled)
  if (records.some((record, i) => record.enabled && record.type === 'subdivision' && record.settings.renderLevels !== undefined
    && record.settings.renderLevels !== record.settings.levels && i !== last)) throw new Error('Separate render Levels require Subdivision at the enabled stack tail. Move dependent tools before it or use equal Levels.')
  return polyStackEvaluator.execute([object.geometry, object.editableMesh, object.uv, object.faceSlots, object.materialSlots, object.modifierStack?.baseMask], () => {
    const mesh = baseMeshSnapshot(object)
    return { mesh, uv: object.uv ?? meshUvSource(mesh), faceSlots: object.faceSlots ?? {}, mask: object.modifierStack?.baseMask ?? null }
  }, records, { materialSlots: object.materialSlots, outputs: object.modifierStack?.outputs, quality }, stopBefore)
}

/** Authoritative evaluated mesh used by selection, render and UV adapters. */
export function objectMeshSnapshot(object: PrimitiveObject): MeshSnapshot { return evaluatePolyObject(object).mesh }
