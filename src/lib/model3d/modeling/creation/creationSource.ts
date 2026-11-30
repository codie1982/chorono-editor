import { Vector3 } from 'three'
import type { Model3DData } from '../../types'
import type { ModelVector, ModelInventory } from '../../content/types'
import { addPrimitive, newPrimitive, updatePrimitive, assertModelingSource, type PrimitiveKind } from '../poly/primitiveSource'
import { addNativeShape, type NativeShapeKind } from './nativeShapeSource'
import { constructionFrame, constructionRotation, type ConstructionPlane } from './constructionGeometry'
export type ModelCreationKind = PrimitiveKind | NativeShapeKind
export interface CreationDraft { id: string; kind: ModelCreationKind; plane: ConstructionPlane; start: ModelVector; end: ModelVector; height: number; secondRadius: number }
/** Measure base dimensions without changing source, preserving every drag quadrant. */
export function creationDimensions(draft: CreationDraft) {
  const f = constructionFrame(draft.plane), delta = new Vector3(draft.end.x - draft.start.x, draft.end.y - draft.start.y, draft.end.z - draft.start.z)
  return { width: Math.abs(delta.dot(f.u)), depth: Math.abs(delta.dot(f.v)), radius: delta.length(), height: Math.abs(draft.height) }
}
/** Build the final validated native source once. Base-only previews are runtime
 * wire overlays; zero dimensions never enter scene JSON or history. */
export function commitCreation(data: Model3DData, inventory: ModelInventory, draft: CreationDraft): Model3DData {
  if ((data.modeling?.objects.length ?? 0) + (data.shapes?.objects.length ?? 0) >= 16 || data.shapes?.objects.some(o => o.id === draft.id)) throw new Error('Creation exceeds the16-object budget or reuses an identity.')
  const { width, depth, radius, height } = creationDimensions(draft), { n } = constructionFrame(draft.plane)
  if (['rectangle', 'circle', 'ellipse'].includes(draft.kind)) return addNativeShape(data, inventory, {
    id: draft.id, name: draft.kind[0].toUpperCase() + draft.kind.slice(1), kind: draft.kind as NativeShapeKind,
    width: draft.kind === 'rectangle' ? width : radius * 2, height: draft.kind === 'rectangle' ? depth : draft.kind === 'circle' ? radius * 2 : draft.secondRadius * 2,
    position: draft.kind === 'rectangle' ? { x: (draft.start.x + draft.end.x) / 2, y: (draft.start.y + draft.end.y) / 2, z: (draft.start.z + draft.end.z) / 2 } : { ...draft.start },
    rotation: constructionRotation(draft.plane, false, true, draft.kind === 'ellipse' ? { x: draft.end.x - draft.start.x, y: draft.end.y - draft.start.y, z: draft.end.z - draft.start.z } : undefined), scale: 1, color: '#8aa9d6',
  })
  const kind = draft.kind as PrimitiveKind, object = newPrimitive(kind, draft.id)
  object.geometry = kind === 'box' ? { kind, width, depth, height } : kind === 'plane' ? { kind, width, depth }
    : kind === 'sphere' ? { kind, radius } : { kind, radius, height }
  const center = kind === 'box' || kind === 'plane' ? new Vector3().addVectors(new Vector3(draft.start.x, draft.start.y, draft.start.z), new Vector3(draft.end.x, draft.end.y, draft.end.z)).multiplyScalar(.5) : new Vector3(draft.start.x, draft.start.y, draft.start.z)
  if (kind !== 'plane' && kind !== 'sphere') center.addScaledVector(n, draft.height / 2)
  object.position = { x: center.x, y: center.y, z: center.z }; object.rotation = constructionRotation(draft.plane, ['box', 'cylinder', 'cone'].includes(kind) && draft.height < 0)
  const result = updatePrimitive(addPrimitive(data, inventory, kind, draft.id), draft.id, () => object)
  assertModelingSource(result.modeling!); return result
}
