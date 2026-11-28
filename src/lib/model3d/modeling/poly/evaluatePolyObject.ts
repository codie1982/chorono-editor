import type { PrimitiveObject } from './primitiveSource'
import { primitiveMeshSnapshot, type MeshSnapshot } from './meshSnapshot'
import { editableMeshSnapshot } from './editableMeshSource'
import { meshUvSource } from '../../uv/meshUvSource'
import { assertPrimitiveUvSource } from '../../uv/primitiveUvValidation'
import { assertEditPolySource } from './editPolySource'
import { extrudeFace, type PolySurface } from './extrudeFace'
import { topologyFingerprint } from '../stack/contracts'

/** Resolve the retained base, preserving the primitive generator namespace
 * across explicit Convert. Source records are borrowed without mutation. */
export function baseMeshSnapshot(object: PrimitiveObject): MeshSnapshot {
  if (!object.editableMesh) return primitiveMeshSnapshot(object.geometry)
  return { ...editableMeshSnapshot(object.editableMesh), generatorVersion: 1, sourceKind: object.geometry.kind } as MeshSnapshot
}

/** Replay the bounded M48 stage from its retained base. Every result carries
 * corner UVs and logical material slots. Missing/rebound topology fails closed
 * with Needs Rebind. Position-only base edits replay against the same IDs.
 * All arrays are immutable source or derived CPU data, without GPU ownership. */
export function evaluatePolyObject(object: PrimitiveObject): PolySurface {
  const mesh = baseMeshSnapshot(object)
  let result: PolySurface = { mesh, uv: object.uv ?? meshUvSource(mesh), faceSlots: object.faceSlots ?? {} }
  if (object.editPoly === undefined) return result
  assertEditPolySource(object.editPoly)
  for (const operation of object.editPoly.operations) {
    if (topologyFingerprint(result.mesh) !== operation.inputFingerprint) throw new Error(`Needs Rebind: ${operation.id} input topology changed.`)
    const next = extrudeFace(result, operation.selectionIds[0], operation.parameters.distance, operation.id)
    if (next === result) throw new Error(`Needs Rebind: ${operation.id} is below the current geometry tolerance.`)
    result = next
    if (operation.uvOverride !== undefined) {
      assertPrimitiveUvSource(operation.uvOverride, result.mesh)
      result = { ...result, uv: operation.uvOverride }
    }
    if (operation.faceSlotsOverride !== undefined) {
      const slots = operation.faceSlotsOverride
      if (!slots || typeof slots !== 'object' || Array.isArray(slots) || Object.entries(slots).some(([face, slot]) =>
        !result.mesh.faces.some(value => value.id === face) || typeof slot !== 'string' || !object.materialSlots?.[slot])) throw new Error('Invalid Edit Poly face material override.')
      result = { ...result, faceSlots: slots }
    }
  }
  return result
}

/** Authoritative evaluated mesh used by selection, render and UV adapters. */
export function objectMeshSnapshot(object: PrimitiveObject): MeshSnapshot { return evaluatePolyObject(object).mesh }
