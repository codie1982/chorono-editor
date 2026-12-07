import { describe, expect, it } from 'vitest'
import { rigidBakeFixture } from '@/lib/bake/__tests__/RigidBodyBakeFixture'
import { parseSceneJson } from '@/lib/format/scene/SceneJsonConverter'
import { newCircleLayer } from '@/lib/defaults'
import { physicsBodyAreaSquareMeters, resolvePhysicsWorldBody } from '@/lib/physics/worldAuthoring'
import { makeEditPhysicsWorldCmd } from './worldCommands'

describe('Physics Scene source commands', () => {
  it('requires creation and separately adds explicit Dynamic and Ground members', () => {
    const { scene, box, floor } = rigidBakeFixture()
    expect(() => makeEditPhysicsWorldCmd({ kind: 'add', layerId: box.id, motionType: 'dynamic' }).execute(scene))
      .toThrow(/Create a Physics Scene/)
    const create = makeEditPhysicsWorldCmd({ kind: 'create' })
    const empty = create.execute(scene)
    expect(empty.physics?.world?.bodies).toEqual([])
    expect(create.undo(empty)).toEqual(scene)

    const addBox = makeEditPhysicsWorldCmd({ kind: 'add', layerId: box.id, motionType: 'dynamic' })
    const withBox = addBox.execute(empty)
    const addFloor = makeEditPhysicsWorldCmd({ kind: 'add', layerId: floor.id, motionType: 'static' })
    const built = addFloor.execute(withBox)
    expect(built.physics?.world?.bodies.map(({ layerId, motionType }) => [layerId, motionType]))
      .toEqual([[box.id, 'dynamic'], [floor.id, 'static']])
    expect(addFloor.undo(built)).toEqual(withBox)
    expect(addFloor.execute(withBox)).toEqual(built)
    expect(built.layers).toBe(scene.layers)
    expect(built.timelines).toBe(scene.timelines)
    expect(parseSceneJson(JSON.stringify(built), true).physics).toEqual(built.physics)
  })

  it('updates or removes only the named body, preserving missing-source diagnostics', () => {
    const { scene, box } = rigidBakeFixture()
    const empty = makeEditPhysicsWorldCmd({ kind: 'create' }).execute(scene)
    const withBody = makeEditPhysicsWorldCmd({ kind: 'add', layerId: box.id, motionType: 'dynamic' }).execute(empty)
    const body = withBody.physics!.world!.bodies[0]
    const assign = makeEditPhysicsWorldCmd({ kind: 'update', body: { ...body, motionType: 'kinematic' } })
    const authored = assign.execute(withBody)
    expect(assign.undo(authored)).toEqual(withBody)
    const missingSource = { ...authored, layers: authored.layers.filter(layer => layer.id !== box.id) }
    expect(parseSceneJson(JSON.stringify(missingSource), true).physics).toEqual(missingSource.physics)
    const remove = makeEditPhysicsWorldCmd({ kind: 'remove', layerId: box.id })
    const removed = remove.execute(missingSource)
    expect(removed.physics?.world?.bodies).toEqual([])
    expect(remove.undo(removed)).toEqual(missingSource)
  })

  it('rejects malformed membership and out-of-range material atomically', () => {
    const { scene, box } = rigidBakeFixture()
    const empty = makeEditPhysicsWorldCmd({ kind: 'create' }).execute(scene)
    const add = makeEditPhysicsWorldCmd({ kind: 'add', layerId: box.id, motionType: 'dynamic' })
    const withBody = add.execute(empty)
    expect(() => add.execute(withBody)).toThrow(/duplicate/)
    const body = withBody.physics!.world!.bodies[0]
    expect(() => makeEditPhysicsWorldCmd({ kind: 'update', body: { ...body, material: { ...body.material, friction: 2 } } })
      .execute(withBody)).toThrow(/friction/)
    expect(withBody.physics!.world!.bodies).toEqual([body])
  })

  it('resolves a fixed mass against uniform world scale, including circular area', () => {
    const { scene, box } = rigidBakeFixture()
    const circle = { ...newCircleLayer(), id: 'circular-body', size: { width: 200, height: 200 } }
    const withCircle = { ...scene, layers: [...scene.layers, circle] }
    const empty = makeEditPhysicsWorldCmd({ kind: 'create' }).execute(withCircle)
    const rectangleScene = makeEditPhysicsWorldCmd({ kind: 'add', layerId: box.id, motionType: 'dynamic' }).execute(empty)
    const ready = makeEditPhysicsWorldCmd({ kind: 'add', layerId: circle.id, motionType: 'dynamic' }).execute(rectangleScene)
    const [rectangleBody, circularBody] = ready.physics!.world!.bodies
    expect(physicsBodyAreaSquareMeters(box, 100)).toBe(1)
    const scaledBox = { ...box, transform: { ...box.transform, scaleX: 2, scaleY: 2 } }
    expect(resolvePhysicsWorldBody({ ...rectangleBody, massKg: 8 }, scaledBox, 100).material.densityKgPerSquareMeter).toBe(2)
    expect(physicsBodyAreaSquareMeters(circle, 100)).toBeCloseTo(Math.PI, 12)
    const input = resolvePhysicsWorldBody({ ...circularBody, massKg: 2 * Math.PI }, circle, 100)
    expect(input).toMatchObject({ collider: 'circle', material: { densityKgPerSquareMeter: 2 } })
    expect(input).not.toHaveProperty('massKg')
  })

})
