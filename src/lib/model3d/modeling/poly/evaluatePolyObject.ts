import type { PrimitiveObject } from './primitiveSource'
import { primitiveMeshSnapshot, type MeshSnapshot } from './meshSnapshot'
import { editableMeshSnapshot } from './editableMeshSource'
import { meshUvSource } from '../../uv/meshUvSource'
import { polyStackEvaluator } from '../stack/PolyStackEvaluator'
import { assertPolyStackSource, polyModifierRecords, type PolyStage } from '../stack/polyStackSource'

/** Resolve the retained base, preserving the primitive generator namespace
 * across explicit Convert. Source records are borrowed without mutation. */
export function baseMeshSnapshot(object: PrimitiveObject): MeshSnapshot {
  if (!object.editableMesh) return primitiveMeshSnapshot(object.geometry)
  return { ...editableMeshSnapshot(object.editableMesh), generatorVersion: 1, sourceKind: object.geometry.kind } as MeshSnapshot
}

/** Evaluate the ordered 3D stack, adapting legacy M48 on read. stopBefore
 * inspects a source-to-output prefix for Select capture/Apply Through. Results
 * carry corner UVs, material slots and a hard vertex mask. Missing topology
 * fails with Needs Rebind; position-only changes replay against stable IDs.
 * Borrowed immutable CPU results use bounded checkpoints, without GPU ownership. */
export function evaluatePolyObject(object: PrimitiveObject, stopBefore?: number, quality: 'viewport' | 'render' = 'viewport'): PolyStage {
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
