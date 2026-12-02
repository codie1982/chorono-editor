import { describe, expect, it } from 'vitest'
import { Matrix4, Vector3 } from 'three'
import { parseSceneJson } from '../../../format/scene/SceneJsonConverter'
import { emptyScene } from '../../../defaults'
import { makeModelObjectMirrorCommand } from '../../../editor/geometryAuthoring/Model3DObjectMirrorCommand'
import { modelDefaults, newModelLayer } from '../../source/modelDefaults'
import { evaluatePolyObject } from '../poly/evaluatePolyObject'
import { addPrimitive, newPrimitive } from '../poly/primitiveSource'
import { modelPlacementMatrix, modelScenePlacementMatrix } from './modelPlacementMatrix'
import { defaultModelObjectMirror, prepareModelObjectMirror } from './modelObjectMirror'

const point = (p: { x: number; y: number; z: number }, matrix: Matrix4) => new Vector3(p.x, p.y, p.z).applyMatrix4(matrix)

describe('3D Object Mirror', () => {
  it('reflects world vertices in all three requested planes with separate editable copies', () => {
    const object = { ...newPrimitive('cone', 'cone'), position: { x: 2, y: 1, z: 3 },
      rotation: { x: 24, y: 89.99, z: 34 }, scale: 1.7 }
    const template = newModelLayer('model', 'asset')
    const inventory = { revision: '0'.repeat(64), nodes: [], clips: [], materials: {}, textures: [], textureColorSpaces: [] }
    const base = addPrimitive(template.model3d!, inventory, 'cone', 'cone')
    const data = { ...base, position: { x: 1, y: 2, z: -1 }, scale: 2,
      rotation: { x: 0, y: 32, z: 15 }, modeling: { version: 2 as const, objects: [object] } }
    const layer = { ...template, model3d: data }
    const scene = { ...emptyScene(), layers: [layer], assets: [{ id: 'asset', type: 'model3d' as const, name: 'Empty', url: 'data:model/gltf+json;base64,e30=' }] }
    const settings = { ...defaultModelObjectMirror, origin: { x: .75, y: 1.25, z: -1.5 }, axes: ['z', 'x', 'y'] as const }
    const preview = prepareModelObjectMirror(data, [object.id], settings)
    const command = makeModelObjectMirrorCommand(scene, layer.id, [object.id], settings)
    const updated = command.execute(scene)
    const [original, ...copies] = updated.layers[0].model3d!.modeling!.objects
    expect(original).toBe(object)
    expect(copies.map(copy => copy.name)).toEqual(['Cone Mirror X', 'Cone Mirror Y', 'Cone Mirror Z'])
    expect(new Set(command.result.createdObjectIds).size).toBe(3)
    const sceneFrame = modelScenePlacementMatrix(data), source = evaluatePolyObject(object)
    for (const [i, placement] of Array.from(preview.placements.entries())) {
      const mirrored = copies[i], stage = evaluatePolyObject(mirrored)
      const originalWorld = sceneFrame.clone().multiply(modelPlacementMatrix(object))
      const mirroredWorld = sceneFrame.clone().multiply(modelPlacementMatrix(mirrored))
      for (const vertex of source.mesh.vertices) {
        const expected = point(vertex.position, originalWorld)
        expected[placement.axis] = 2 * settings.origin[placement.axis] - expected[placement.axis]
        expect(point(vertex.position, sceneFrame.clone().multiply(new Matrix4().fromArray(placement.matrix))).distanceTo(expected)).toBeLessThan(1e-8)
        expect(point(stage.mesh.vertices.find(v => v.id === vertex.id)!.position, mirroredWorld).distanceTo(expected)).toBeLessThan(1e-8)
      }
      expect(stage.mesh.faces.map(face => face.corners.map(corner => corner.halfEdgeId))).toEqual(
        source.mesh.faces.map(face => face.corners.map(corner => corner.halfEdgeId).reverse()))
      expect(stage.uv.channels[0].corners).toEqual(source.uv.channels[0].corners)
      expect(mirrored.scale).toBe(object.scale)
    }
    expect(command.undo(updated)).toEqual(scene)
    expect(command.execute(command.undo(updated))).toEqual(updated)
    const portable = JSON.stringify(updated)
    expect(parseSceneJson(portable, true).layers[0].model3d!.modeling!.objects).toEqual(JSON.parse(portable).layers[0].model3d.modeling.objects)
  })

  it('uses the primary unscaled local axes for the whole selection and rejects overflow', () => {
    const a = { ...newPrimitive('box', 'a'), position: { x: 2, y: 1, z: 3 }, rotation: { x: 0, y: 0, z: 90 }, scale: 2 }
    const b = { ...newPrimitive('box', 'b'), position: { x: 2, y: 4, z: 3 } }
    const data = { ...modelDefaults(), modeling: { version: 2 as const, objects: [a, b] } }
    const { placements } = prepareModelObjectMirror(data, ['a', 'b'], { axes: ['x'], space: 'local', origin: { x: 1, y: 0, z: 0 } })
    expect(placements[0].position.y).toBeCloseTo(3, 12)
    expect(placements[1].position.y).toBeCloseTo(0, 12)
    const full = { ...data, modeling: { version: 2 as const, objects: Array.from({ length: 15 }, (_, i) => ({ ...a, id: 'n' + i })) } }
    expect(() => prepareModelObjectMirror(full, ['n0'], { ...defaultModelObjectMirror, axes: ['x', 'y'] })).toThrow('16-object budget')
  })
})
