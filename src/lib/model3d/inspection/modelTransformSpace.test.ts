import { describe, expect, it } from 'vitest'
import { Euler, Group, MathUtils, PerspectiveCamera, Quaternion, Vector3 } from 'three'
import { projectOrientedModelGizmo } from '../render/projectModelGizmo'
import { modelAxisSnap } from '../modeling/object-tools/modelAxisSnap'
import { modelGizmoOffset, orientModelRotation } from './modelTransformSpace'

const tuple = (value: { x: number; y: number; z: number }) => [value.x, value.y, value.z]

describe('3D transform spaces', () => {
  it('rotates Local with the object and expresses fixed Scene directions through an imported parent', () => {
    const parent = new Group(), object = new Group(), camera = new PerspectiveCamera(45, 4 / 3, .1, 100)
    parent.add(object); parent.rotation.y = Math.PI / 2; object.rotation.z = Math.PI / 2
    camera.position.set(4, 3, 8); camera.lookAt(0, 0, 0); camera.updateMatrixWorld()
    const local = projectOrientedModelGizmo(object, camera, 800, 600, 'local')
    const scene = projectOrientedModelGizmo(object, camera, 800, 600, 'scene')
    expect(tuple(modelGizmoOffset({ x: 2 }, local.sourceAxes))).toEqual([expect.closeTo(0), expect.closeTo(2), expect.closeTo(0)])
    expect(tuple(modelGizmoOffset({ x: 2 }, scene.sourceAxes))).toEqual([expect.closeTo(0), expect.closeTo(0), expect.closeTo(2)])
    const worldOffset = new Vector3(...tuple(modelGizmoOffset({ x: 2 }, scene.sourceAxes)) as [number, number, number]).applyMatrix4(parent.matrixWorld)
    expect(worldOffset.toArray()).toEqual([expect.closeTo(2), expect.closeTo(0), expect.closeTo(0)])
  })

  it('keeps View X/Y screen parallel under roll and admits an end-on depth handle', () => {
    const object = new Group(), camera = new PerspectiveCamera(45, 4 / 3, .1, 100)
    object.position.set(1, .5, 0)
    camera.position.set(4, 3, 8); camera.lookAt(0, 0, 0); camera.rotateZ(.35); camera.updateMatrixWorld()
    const view = projectOrientedModelGizmo(object, camera, 800, 600, 'view')
    expect(view.axes.x.y).toBeCloseTo(view.origin.y)
    expect(view.axes.y.x).toBeCloseTo(view.origin.x)
    expect(view.axes.x.x).toBeGreaterThan(view.origin.x)
    expect(view.axes.y.y).toBeLessThan(view.origin.y)
    expect(view.axes.z).toEqual(view.origin)
    expect(view.unitsPerHandle.z).toBeGreaterThan(0)
  })

  it('composes quaternion rotations and keeps Euler keys continuous across 180 degrees', () => {
    expect(orientModelRotation({ x: 0, y: 0, z: 179 }, { x: 0, y: 0, z: 1 }, 5).z).toBeCloseTo(184)
    const angles = orientModelRotation({ x: 0, y: 0, z: 90 }, { x: 0, y: 1, z: 0 }, 90)
    const q = new Quaternion().setFromEuler(new Euler(MathUtils.degToRad(angles.x), MathUtils.degToRad(angles.y), MathUtils.degToRad(angles.z)))
    expect(new Vector3(0, 1, 0).applyQuaternion(q).toArray()).toEqual([expect.closeTo(0), expect.closeTo(0), expect.closeTo(1)])
  })

  it('keeps the other coordinate fixed while snapping along a diagonal authored axis', () => {
    const unit = Math.SQRT1_2, direction = { x: unit, y: unit, z: 0 }
    const result = modelAxisSnap({ x: 0, y: 0, z: 3 }, 'x', 1.35,
      [{ id: 'target', type: 'vertex', point: { x: 1, y: 1, z: 3 } }], point => ({ x: point.x * 100, y: point.y * 100 }), 15, 0, direction)
    expect(result.target?.id).toBe('target')
    expect(tuple(result.point)).toEqual([expect.closeTo(1), expect.closeTo(1), 3])
  })
})
