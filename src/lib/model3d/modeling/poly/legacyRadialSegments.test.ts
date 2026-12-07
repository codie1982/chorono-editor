import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { withModelContent } from '../../content/modelContent'
import { emptyScene } from '../../../defaults'
import { parseSceneJson } from '../../../format/scene/SceneJsonConverter'
import { modelDefaults, newModelLayer, validateModel } from '../../source/modelDefaults'
import { primitiveMeshSnapshot } from './meshSnapshot'
import { primitiveSegmentControls } from './primitiveSegments'
import { changePrimitiveSegments } from './primitiveSegmentActions'
import { assertModelingSource, newPrimitive, type PrimitiveKind } from './primitiveSource'

// Captured from e117d605's radial-only generator, before integrating the multi-axis recipe.
const legacy = [
  { kind: 'sphere', vertices: 122, edges: 248, faces: 128, sha256: 'c9b65eb9454265b10cd2cc0927a3ab24d7a3fce76feaaeead4fc5e53eea9167a' },
  { kind: 'cylinder', vertices: 16, edges: 24, faces: 10, sha256: 'cb75c4049605f31a01621a722ea4c0d926d67fde38f2c85e3f31bd76e563dcab' },
  { kind: 'cone', vertices: 9, edges: 16, faces: 9, sha256: 'b74bb427985372a9c276690f7f72875e87dba05030bc0dae5578fe534a524389' },
] as const

/** A source v5/modeling v2 record in the radial-only worktree's serialized format. */
function source(kind: Extract<PrimitiveKind, 'sphere' | 'cylinder' | 'cone'>) {
  const object = newPrimitive(kind, 'legacy')
  object.geometry = kind === 'sphere' ? { kind, radius: 1, radialSegments: 8 }
    : { kind, radius: 1, height: 2, radialSegments: 8 }
  return { ...withModelContent(modelDefaults('asset'), { revision: 'a'.repeat(64), nodes: [], clips: [], materials: {}, textures: [], textureColorSpaces: [] }), version: 5 as const, modeling: { version: 2 as const, objects: [object] } }
}

describe('radial-only v0.6.0 project compatibility', () => {
  it.each(legacy)('preserves $kind vertex, edge, corner and UV identities on save/reopen', fixture => {
    const data = source(fixture.kind), scene = emptyScene()
    scene.layers = [{ ...newModelLayer('model', 'asset'), model3d: data }]
    const reopened = parseSceneJson(JSON.stringify(scene), true).layers[0].model3d!
    expect(reopened).toEqual(data)
    expect(() => validateModel(reopened)).not.toThrow()
    const mesh = primitiveMeshSnapshot(reopened.modeling!.objects[0].geometry)
    expect(mesh.generatorVersion).toBe(1)
    expect([mesh.vertices.length, mesh.edges.length, mesh.faces.length]).toEqual([fixture.vertices, fixture.edges, fixture.faces])
    expect(mesh.vertices.length - mesh.edges.length + mesh.faces.length).toBe(2)
    const { vertices, edges, faces, halfEdges } = mesh
    expect(createHash('sha256').update(JSON.stringify({ vertices, edges, faces, halfEdges })).digest('hex')).toBe(fixture.sha256)
  })

  it('retains the old recipe on a radial edit and rejects mixed generator profiles', () => {
    const before = source('cylinder'), geometry = before.modeling.objects[0].geometry
    expect(primitiveSegmentControls(geometry)).toMatchObject([{ axis: 'radial', value: 8, min: 3, max: 64 }])
    const after = changePrimitiveSegments(before, 'legacy', 'radial', 12)
    expect(after.modeling!.objects[0].geometry).toEqual({ kind: 'cylinder', radius: 1, height: 2, radialSegments: 12 })
    expect(before.modeling.objects[0].geometry).toEqual(geometry)
    expect(() => changePrimitiveSegments(before, 'legacy', 'height', 2)).toThrow('radial axis only')
    const mixed = structuredClone(before.modeling)
    mixed.objects[0].geometry.segments = { radial: 8 }
    expect(() => assertModelingSource(mixed)).toThrow('cannot be combined')
    for (const radialSegments of [2, 65, 8.5]) {
      const invalid = source('cylinder')
      invalid.modeling.objects[0].geometry = { kind: 'cylinder', radius: 1, height: 2, radialSegments }
      expect(() => assertModelingSource(invalid.modeling)).toThrow('legacy radial segment count')
    }
  })
})
