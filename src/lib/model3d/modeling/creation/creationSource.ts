import { DEFAULT_PRIMITIVE_RADIAL_SEGMENTS } from '../poly/primitiveSegments'
import { Vector3 } from 'three'
import type { Model3DData } from '../../types'
import type { ModelVector, ModelInventory } from '../../content/types'
import { addPrimitive, newPrimitive, updatePrimitive, assertModelingSource, type PrimitiveKind } from '../poly/primitiveSource'
import { addNativeShape, type NativeShapeKind } from './nativeShapeSource'
import { constructionFrame, constructionRotation, type ConstructionPlane } from './constructionGeometry'
export type ModelCreationKind = PrimitiveKind | NativeShapeKind
export type CreationStage = 'base' | 'secondary'
export interface CreationDraft { id: string; kind: ModelCreationKind; plane: ConstructionPlane; start: ModelVector; end: ModelVector; height: number; secondRadius: number; radialSegments?: number }
/** Measure base dimensions without changing source, preserving every drag quadrant. */
export function creationDimensions(draft: CreationDraft) {
  const f = constructionFrame(draft.plane), delta = new Vector3(draft.end.x - draft.start.x, draft.end.y - draft.start.y, draft.end.z - draft.start.z)
  return { width: Math.abs(delta.dot(f.u)), depth: Math.abs(delta.dot(f.v)), radius: delta.length(), height: Math.abs(draft.height) }
}

interface CreationDimensionGuide {
  readonly label: 'W' | 'L' | 'R' | 'R₂' | 'H'
  readonly from: Vector3
  readonly to: Vector3
  readonly metres: number
}

/** Build dimension segments from the same local-metre draft as creation
 * commit. Guides follow the signed drag quadrant and construction normal.
 * Height is drawn along the signed axis and displayed as a positive length. */
export function creationDimensionGuides(draft: CreationDraft, stage: CreationStage): readonly CreationDimensionGuide[] {
  const { u, v, n } = constructionFrame(draft.plane), dimensions = creationDimensions(draft)
  const from = new Vector3(draft.start.x, draft.start.y, draft.start.z), end = new Vector3(draft.end.x, draft.end.y, draft.end.z)
  const delta = end.clone().sub(from)
  if (stage === 'secondary' && draft.kind === 'ellipse') {
    const minor = n.clone().cross(delta.lengthSq() ? delta.clone().normalize() : u)
    return [{ label: 'R₂', from, to: from.clone().addScaledVector(minor, draft.secondRadius), metres: Math.abs(draft.secondRadius) }]
  }
  if (stage === 'secondary' && (draft.kind === 'box' || draft.kind === 'cylinder' || draft.kind === 'cone')) {
    const base = draft.kind === 'box' ? end : from
    return [{ label: 'H', from: base, to: base.clone().addScaledVector(n, draft.height), metres: dimensions.height }]
  }
  if (draft.kind === 'box' || draft.kind === 'plane' || draft.kind === 'rectangle') return [
    { label: 'W', from, to: from.clone().addScaledVector(u, delta.dot(u)), metres: dimensions.width },
    { label: 'L', from, to: from.clone().addScaledVector(v, delta.dot(v)), metres: dimensions.depth },
  ]
  return [{ label: 'R', from, to: end, metres: dimensions.radius }]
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
  if ('radius' in object.geometry && draft.radialSegments !== undefined && draft.radialSegments !== DEFAULT_PRIMITIVE_RADIAL_SEGMENTS) {
    object.geometry.radialSegments = draft.radialSegments
  }
  const center = kind === 'box' || kind === 'plane' ? new Vector3().addVectors(new Vector3(draft.start.x, draft.start.y, draft.start.z), new Vector3(draft.end.x, draft.end.y, draft.end.z)).multiplyScalar(.5) : new Vector3(draft.start.x, draft.start.y, draft.start.z)
  if (kind !== 'plane' && kind !== 'sphere') center.addScaledVector(n, draft.height / 2)
  object.position = { x: center.x, y: center.y, z: center.z }; object.rotation = constructionRotation(draft.plane, ['box', 'cylinder', 'cone'].includes(kind) && draft.height < 0)
  const result = updatePrimitive(addPrimitive(data, inventory, kind, draft.id), draft.id, () => object)
  // Alternate topology uses the existing v5/v6 modeling profile so old
  // Player targets reject it through the same compatibility check as Edit Mesh.
  const segmentProfile: Model3DData = 'radialSegments' in object.geometry
    ? { ...result, version: result.version < 5 ? 5 : result.version, modeling: { ...result.modeling!, version: 2 } }
    : result
  assertModelingSource(segmentProfile.modeling!)
  return segmentProfile
}
