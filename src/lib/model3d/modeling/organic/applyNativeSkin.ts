import { Matrix3, Matrix4, Vector3 } from 'three'
import { topologyFingerprint } from '../stack/contracts'
import { nativeBoneMatrices, nativeRestFingerprint, type NativeSkinSource } from './nativeSkinSource'
import { meshBorderEdges, meshElements, type MeshSnapshot } from '../poly/meshSnapshot'
import { meshFaceAreaVector, triangulateMesh } from '../poly/meshTriangulation'
import { meshSignedVolume } from '../poly/meshVolume'
import { assertMeshSelfIntersectionFree } from '../poly/meshSurfaceCollision'
import type { ModelVector } from '../../content/types'
/** Q1-O static native LBS + bind-space relative/corrective morph trial.
 * Object-owned skeleton shares mesh-local placement, so S=Jpose·inverseBind;
 * renderer applies the common object/scene/world transform exactly once.
 * Morph deltas add BEFORE Skin. Optional driver is local Euler pose angle,
 * not sampled world rotation. Unknown topology/rest/IDs reject Needs Rebind.
 * Rigid bones,≤4 influences; unweighted vertices remain rest/morphed input.
 * Normals rebuild from final faces; UV/material/IDs/topology remain unchanged.
 * This does not alter imported glTF skin or its preserved inverse binds. */
export function applyNativeSkin(input: MeshSnapshot, source: NativeSkinSource): MeshSnapshot {
  return deformSkinMesh(input, nativeSkinVertexEvaluator(input, source).position, 'Native Skin')
}

/** Compute reference-relative transforms once in mesh-local units. Both
 * primitive surfaces and decoded GLB vertex streams reuse this evaluator.
 * Structural binding checks have no renderer or GPU dependencies. */
export function nativeSkinVertexEvaluator(input: MeshSnapshot, source: NativeSkinSource) {
  const vertices = new Set(input.vertices.map(v => v.id))
  if (source.bind.inputFingerprint !== topologyFingerprint(input) || source.bind.restFingerprint !== nativeRestFingerprint(source.bones)) throw new Error('Needs Rebind: native Skin topology or rest hierarchy changed. Rebind to Rest explicitly.')
  if (Object.keys(source.weights).some(id => !vertices.has(id)) || source.morphs.some(m => Object.keys(m.deltas).some(id => !vertices.has(id)))) throw new Error('Needs Rebind: native weight/corrective vertex is missing.')
  const posed = nativeBoneMatrices(source.bones), identity = new Matrix4().elements
  const transforms = new Map(source.bones.map(b => [b.id, posed.get(b.id)!.clone().multiply(new Matrix4().fromArray(source.bind.inverseBind[b.id]))]))
  const exactRest = new Set(Array.from(transforms).filter(([, m]) => m.elements.every((v, i) => Math.abs(v - identity[i]) <= 1e-12)).map(([id]) => id))
  const morphs = source.morphs.map(m => { const d = m.driver, angle = d && source.bones.find(b => b.id === d.boneId)!.poseDelta.rotation[d.axis]; return { ...m, amount: m.weight * (d ? Math.max(0, Math.min(1, ((angle as number) - d.from) / (d.to - d.from))) : 1) } }).filter(m => m.amount)
  const position = (p: ModelVector, id: string) => {
    const rest = new Vector3(p.x, p.y, p.z)
    for (const morph of morphs) { const d = Object.hasOwn(morph.deltas, id) && morph.deltas[id]; if (d) rest.addScaledVector(new Vector3(d.x, d.y, d.z), morph.amount) }
    const weights = Object.hasOwn(source.weights, id) ? source.weights[id] : undefined
    if (!weights || weights.every(w => exactRest.has(w.boneId))) return { x: rest.x, y: rest.y, z: rest.z }
    const result = new Vector3()
    for (const w of weights) result.addScaledVector(rest.clone().applyMatrix4(transforms.get(w.boneId)!), w.weight)
    return { x: result.x, y: result.y, z: result.z }
  }
  // Normal and tangent attributes have no translation. Retain the decoded
  // smoothing groups, and re-normalize the blended direction after skinning.
  const direction = (v: Vector3, id: string, out: Vector3): Vector3 => {
    const weights = Object.hasOwn(source.weights, id) ? source.weights[id] : undefined
    if (!weights || weights.every(w => exactRest.has(w.boneId))) return out.copy(v)
    const offset = new Vector3()
    out.set(0, 0, 0)
    for (const w of weights) out.addScaledVector(offset.copy(v).applyMatrix3(linear.get(w.boneId)!), w.weight)
    return out.lengthSq() > 1e-20 ? out.normalize() : out.copy(v)
  }
  const linear = new Map(Array.from(transforms, ([id, matrix]) => [id, new Matrix3().setFromMatrix4(matrix)]))
  return { position, direction, rest: morphs.length === 0 && Object.values(source.weights).every(weights => weights.every(w => exactRest.has(w.boneId))) }
}


/** Preserve logical IDs and corner UVs while recomputing flat face normals.
 * At rest this returns the exact original mesh. Invalid surfaces fail before
 * a preview or an output replaces the last valid geometry. */
function deformSkinMesh(input: MeshSnapshot, map: (p: ModelVector, id: string) => ModelVector, label: string): MeshSnapshot {
  const vertices = input.vertices.map(vertex => ({ ...vertex, position: map(vertex.position, vertex.id) }))
  if (vertices.every((vertex, i) => {
    const p = input.vertices[i].position
    return p.x === vertex.position.x && p.y === vertex.position.y && p.z === vertex.position.z
  })) return input
  const positions = new Map(vertices.map(vertex => [vertex.id, vertex.position]))
  const faces = input.faces.map(face => {
    const area = meshFaceAreaVector(face.corners.map(corner => positions.get(corner.vertexId)!))
    const length = Math.hypot(area.x, area.y, area.z)
    if (length < 1e-12) throw new Error(`${label} collapses a face.`)
    const normal = { x: area.x / length, y: area.y / length, z: area.z / length }
    return { ...face, corners: face.corners.map(corner => ({ ...corner, normal })) }
  })
  const mesh = { ...input, vertices, faces }
  assertMeshSelfIntersectionFree(mesh, 1e-8, label)
  const halves = new Map(input.halfEdges.map(half => [half.id, half]))
  const open = new Set(meshBorderEdges(input).map(edge => halves.get(edge.halfEdgeIds[0])!.faceId))
  const restTriangles = triangulateMesh(input), triangles = triangulateMesh(mesh)
  for (const component of meshElements(input)) {
    if (component.some(id => open.has(id))) continue
    const ids = new Set(component)
    const restVolume = meshSignedVolume(input, ids, restTriangles), volume = meshSignedVolume(mesh, ids, triangles)
    if (Math.abs(volume) <= 1e-24 || Math.sign(volume) !== Math.sign(restVolume))
      throw new Error(`${label} collapses or inverts a closed component.`)
  }
  return mesh
}
