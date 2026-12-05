import { describe, expect, it } from 'vitest'
import { Mesh, OrthographicCamera, PerspectiveCamera, Vector3 } from 'three'
import { modelAxisSnap, modelSceneOriginSnapTarget, type ModelSnapTarget } from './modelAxisSnap'
import { collectModelSnapTargets } from './collectModelSnapTargets'
import { modelPlacementMatrix } from './modelPlacementMatrix'
import { snapIncrement } from '../../../snap/snapIncrement'
import { newModelLayer } from '../../source/modelDefaults'
import { addPrimitive } from '../poly/primitiveSource'
import { objectMeshSnapshot } from '../poly/evaluatePolyObject'
import { PrimitivePolyView } from '../poly/PrimitivePolyView'
import { primitiveRenderGeometry } from '../poly/PrimitiveRenderGeometry'
import { editPolyModifierStack } from '../stack/polyStackActions'

const origin = { x: 0, y: 0, z: 0 }
const target: ModelSnapTarget = { id: 'box:v0', type: 'vertex', point: { x: 1, y: 0, z: 0 } }
const settings = { origins: true, vertices: true, midpoints: true }
const inventory = { revision: '0'.repeat(64), nodes: [], clips: [], materials: {}, textures: [], textureColorSpaces: [] }

describe('native 3D axis-constrained Snap and shared 2D increments', () => {
  it('uses exact metre coordinates within a fixed pixel radius and preserves the two constrained coordinates', () => {
    const project = (p: typeof origin) => ({ x: p.x * 100, y: p.y * 100 })
    const result = modelAxisSnap(origin, 'x', .96, [target], project, 10, .1)
    expect(result.point).toEqual({ x: 1, y: 0, z: 0 }); expect(result.target).toBe(target)
    expect(modelAxisSnap(origin, 'x', .8, [target], project, 10).delta).toBe(.8)
    const raised = { x: 0, y: .02, z: .03 }
    expect(modelAxisSnap(raised, 'x', .96, [target], project, 10).point).toEqual({ x: 1, y: .02, z: .03 })
    expect(modelAxisSnap(origin, 'x', .96, [{ ...target, point: { x: 1, y: 4, z: 0 } }], project, 10).target).toBeUndefined()
  })

  it.each(['perspective', 'orthographic'] as const)('acquires at 9 px and rejects at 11 px in a %s camera at different zooms', kind => {
    for (const zoom of [1, 4]) {
      const camera = kind === 'perspective' ? new PerspectiveCamera(45, 1, .01, 100) : new OrthographicCamera(-2, 2, 2, -2, .01, 100)
      camera.position.set(0, 0, 5); camera.lookAt(0, 0, 0); camera.zoom = zoom; camera.updateProjectionMatrix(); camera.updateMatrixWorld()
      const project = (p: typeof origin) => { const q = new Vector3(p.x, p.y, p.z).project(camera); return q.z < -1 || q.z > 1 ? undefined : { x: (q.x + 1) * 300, y: (1 - q.y) * 300 } }
      const scale = project(target.point)!.x - project(origin)!.x
      expect(modelAxisSnap(origin, 'x', 1 - 9 / scale, [target], project, 10).delta).toBe(1)
      expect(modelAxisSnap(origin, 'x', 1 - 11 / scale, [target], project, 10).target).toBeUndefined()
    }
  })

  it('resolves ties deterministically, clips/collapsed axes and keeps disabled/invalid increments unchanged', () => {
    const project = (p: typeof origin) => ({ x: p.x * 100, y: p.y * 100 })
    const targets = [{ ...target, id: 'z' }, { ...target, id: 'a' }, { ...target, id: 'pivot', type: 'origin' as const }]
    expect(modelAxisSnap(origin, 'x', .96, targets.reverse(), project, 10, .1).target?.id).toBe('pivot')
    expect(modelAxisSnap(origin, 'x', .96, targets.filter(t => t.type !== 'origin'), project, 10).target?.id).toBe('a')
    expect(modelAxisSnap(origin, 'z', .96, targets, project, 10).delta).toBe(.96)
    expect(modelAxisSnap(origin, 'x', .96, targets, () => undefined, 10).delta).toBe(.96)
    expect(modelAxisSnap(origin, 'x', .96, targets, project, 0).delta).toBe(.96)
    expect(modelAxisSnap(origin, 'x', .96, [], project, 10, .1).grid).toBe(true)
    expect(snapIncrement(22, 15)).toBe(15); expect(snapIncrement(1.024, .05)).toBe(1)
    for (const step of [0, -1, NaN, Infinity]) expect(snapIncrement(.123, step)).toBe(.123)
  })

  it('collects evaluated logical vertices/midpoints with placement, exclusions, occlusion and bounds', () => {
    let data = addPrimitive(newModelLayer('model', 'asset').model3d!, inventory, 'box', 'moving')
    data = addPrimitive(data, inventory, 'box', 'target')
    const object = { ...data.modeling!.objects[1], position: { x: 2, y: 1, z: 0 }, rotation: { x: 0, y: 0, z: 90 }, scale: 2 }
    data = { ...data, modeling: { ...data.modeling!, objects: [data.modeling!.objects[0], object] } }
    const mesh = objectMeshSnapshot(object), geometry = primitiveRenderGeometry(mesh), camera = new PerspectiveCamera(45, 1, .01, 100), model = new Mesh(geometry)
    model.applyMatrix4(modelPlacementMatrix(object)); model.updateMatrixWorld(); camera.position.set(2, 2, 6); camera.lookAt(2, 1, 0); camera.updateMatrixWorld()
    const projection = new PrimitivePolyView(model, camera, mesh, 600, 600).project(true)
    expect(Object.keys(projection.visibleMidpoints!)).toHaveLength(7)
    const collected = collectModelSnapTargets(data, 'moving', settings, () => projection, () => true)
    expect(collected.filter(t => t.type === 'midpoint')).toHaveLength(7)
    expect(collected.filter(t => t.type === 'vertex').length).toBeLessThan(8)
    expect(collected.find(t => t.type === 'origin')!.point).toEqual(object.position)
    const v = mesh.vertices.find(vertex => projection.visibleVertices!.includes(vertex.id))!, p = v.position
    const expected = new Vector3(p.x, p.y, p.z).applyMatrix4(modelPlacementMatrix(object))
    expect(collected.find(t => t.id === `target:${v.id}`)!.point.x).toBeCloseTo(expected.x, 10)
    expect(collectModelSnapTargets(data, 'moving', { ...settings, origins: false }, () => projection, () => false)).toEqual([])
    expect(collectModelSnapTargets(data, 'moving', { origins: false, vertices: false, midpoints: false }, () => { throw Error('unused') }, () => true)).toEqual([])
    geometry.dispose()
  })

  it('rejects excessive visibility work before querying/rendering a dense target', () => {
    let data = addPrimitive(newModelLayer('model', 'asset').model3d!, inventory, 'box', 'target')
    data = editPolyModifierStack(data, 'target', { kind: 'add', type: 'subdivision', id: 'subd' })
    data = editPolyModifierStack(data, 'target', { kind: 'update', id: 'subd', settings: { levels: 4 } })
    expect(() => collectModelSnapTargets(data, 'moving', settings, () => { throw Error('should not query') }, () => true)).toThrow('budget')
  })

  it('offers the scene reference without mesh queries and preserves the constrained coordinates', () => {
    const data = newModelLayer('model', 'asset').model3d!
    const targets = collectModelSnapTargets(data, 'moving', { sceneOrigin: true, origins: false, vertices: false, midpoints: false },
      () => { throw new Error('unused mesh projection') }, () => { throw new Error('unused occlusion test') })
    expect(targets).toEqual([modelSceneOriginSnapTarget])
    const start = { x: .4, y: .03, z: -.02 }
    const project = ({ x, y }: typeof origin) => ({ x: x * 100, y: y * 100 })
    const hit = modelAxisSnap(start, 'x', -.35, targets, project, 10)
    expect(hit.target).toBe(modelSceneOriginSnapTarget)
    expect(hit.delta).toBe(-.4)
    expect(hit.point).toEqual({ x: 0, y: .03, z: -.02 })
    expect(modelAxisSnap(start, 'x', -.2, targets, project, 10).target).toBeUndefined()
    expect(modelAxisSnap({ ...start, y: 0 }, 'x', -.36, targets, project, 10, .1).target).toBe(modelSceneOriginSnapTarget)
  })
})
