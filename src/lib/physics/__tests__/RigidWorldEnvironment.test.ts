import { describe, expect, it } from 'vitest'
import { rigidBakeFixture } from '@/lib/bake/__tests__/RigidBodyBakeFixture'
import { makeEditPhysicsWorldCmd } from '@/lib/editor/physics/worldCommands'
import { RigidBodySceneCompiler, hashRigidBodyBakeRecipe } from '../RigidBodySceneCompiler'
import { prepareRigidWorldEnvironment } from '../RigidWorldEnvironment'

function environmentFixture() {
  const { scene, recipe } = rigidBakeFixture()
  return {
    bodies: [recipe.bodies[0]],
    scene: { ...scene, editorGuides: {
      version: 1 as const, guides: [], helpers: [
        { id: 'ground-1', kind: 'ground' as const, points: [{ x: 850, y: 440 }, { x: 50, y: 400 }] },
        { id: 'wind-1', kind: 'wind' as const, points: [{ x: 200, y: 300 }, { x: 100, y: 300 }],
          physics: { magnitude: 2, radiusPx: 150 } },
        { id: 'floor-ref', kind: 'collider' as const, points: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
          physics: { layerId: 'floor' } },
      ],
    } },
  }
}

describe('Physics Scene helper bindings', () => {
  it('keeps normalized Ground, sparse SI force fields and rendered source separate', () => {
    const { scene, bodies } = environmentFixture()
    const compiled = prepareRigidWorldEnvironment(scene, bodies, ['ground-1', 'wind-1'], 100)
    expect(compiled.scene.layers).toHaveLength(scene.layers.length + 1)
    expect(compiled.scene.layers.at(-1)).toMatchObject({ id: 'physics-helper:ground-1', size: { width: 800, height: 40 },
      transform: { x: 50, y: 400 } })
    expect(compiled.bodies.map(body => [body.layerId, body.motionType])).toEqual([['box', 'dynamic'], ['physics-helper:ground-1', 'static']])
    expect(compiled.environment?.accelerations).toEqual([
      { id: 'wind-1', kind: 'wind', originMeters: { x: 2, y: 3 }, acceleration: { x: -2, y: 0 }, radiusMeters: 1.5 },
    ])
    expect(scene.layers.some(layer => layer.id === 'physics-helper:ground-1')).toBe(false)
    expect(prepareRigidWorldEnvironment(scene, bodies, [], 100).scene).toBe(scene)
  })

  it('allows one linked collider without duplicating explicit artwork membership', () => {
    const { scene, bodies } = environmentFixture()
    const adapted = prepareRigidWorldEnvironment(scene, bodies, ['floor-ref'], 100)
    expect(adapted.scene).toBe(scene)
    expect(adapted.environment?.colliderLayerIds).toEqual(['floor'])
    expect(() => prepareRigidWorldEnvironment(scene, adapted.bodies, ['floor-ref'], 100)).toThrow(/already included/)
    expect(() => prepareRigidWorldEnvironment(scene, bodies, ['missing-collider'], 100)).toThrow(/missing/)
  })

  it('re-resolves helper geometry during freshness checks, preserving same-source recipe hashes', () => {
    const { scene, bodies } = environmentFixture()
    const compiler = new RigidBodySceneCompiler()
    const recipe = compiler.compile(scene, { timelineId: 'main', startTimeMs: 0, durationMs: 3000,
      environmentHelperIds: ['ground-1', 'wind-1'], bodies })
    expect(recipe.bodies[1].centerPx).toEqual({ x: 450, y: 420 })
    expect(recipe.environment?.helperIds).toEqual(['ground-1', 'wind-1'])
    expect(hashRigidBodyBakeRecipe(recipe)).toBe(recipe.recipeHash)
    expect(compiler.isCurrent(recipe, scene)).toBe(true)
    const moved = { ...scene, editorGuides: { ...scene.editorGuides,
      helpers: scene.editorGuides.helpers.map(helper => helper.id === 'ground-1'
        ? { ...helper, points: helper.points.map(point => ({ ...point, y: point.y - 50 })) } : helper),
    } }
    expect(compiler.isCurrent(recipe, moved)).toBe(false)
  })

  it('keeps world membership explicit and reverses attachment as one source edit', () => {
    const { scene } = environmentFixture()
    const world = makeEditPhysicsWorldCmd({ kind: 'create' }).execute(scene)
    expect(world.physics?.world?.helperIds).toBeUndefined()
    const attach = makeEditPhysicsWorldCmd({ kind: 'helper', helperId: 'ground-1', enabled: true })
    const linked = attach.execute(world)
    expect(linked.physics?.world?.helperIds).toEqual(['ground-1'])
    expect(linked.editorGuides).toBe(world.editorGuides)
    expect(attach.undo(linked)).toEqual(world)
    expect(() => makeEditPhysicsWorldCmd({ kind: 'helper', helperId: 'missing', enabled: true }).execute(world)).toThrow(/existing physics helper/)
  })
})
