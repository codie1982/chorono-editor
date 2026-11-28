import { meshUvSource } from '../../uv/meshUvSource'
import type { Model3DData } from '../../types'
import { topologyFingerprint } from '../stack/contracts'
import { baseMeshSnapshot, editableMeshSnapshot, objectMeshSnapshot, type EditableMeshSource } from './editableMesh'

/** Explicit Convert freezes a detached editable base and promotes only this
 * source to v5/modeling v2. Preserves object/corner IDs, all admitted UV channels,
 * materials, imported bytes, clips and placement. Repeat conversion is a no-op.
 * A stale fingerprint or frozen object fails before returning a candidate. */
export function convertPrimitiveToEditable(data: Model3DData, objectId: string, expectedFingerprint: string): Model3DData {
  const object = data.modeling?.objects.find(value => value.id === objectId)
  if (!object || object.frozen || object.visible === false) throw new Error('Select one visible, editable mesh.')
  const mesh = objectMeshSnapshot(object)
  if (topologyFingerprint(mesh) !== expectedFingerprint) throw new Error('The mesh topology changed. Select the mesh again.')
  if (object.editableMesh) return data
  const base = baseMeshSnapshot(object)
  const editableMesh: EditableMeshSource = { version: 1, topologyRevision: 0, positionRevision: 0, attributeRevision: 0,
    vertices: base.vertices.map(vertex => ({ id: vertex.id, position: { ...vertex.position } })),
    faces: structuredClone(base.faces), edges: base.edges.map(edge => ({ id: edge.id, vertices: [...edge.vertices] })) }
  editableMeshSnapshot(editableMesh)
  const next = { ...object, editableMesh, uv: structuredClone(object.uv ?? meshUvSource(base)) }
  return { ...data, version: 5, modeling: { ...data.modeling!, version: 2,
    objects: data.modeling!.objects.map(value => value.id === object.id ? next : value) } }
}
