import { describe, expect, it } from 'vitest'
import { emptyScene, newRectLayer, newParticleEmitterLayer } from '@/lib/defaults'
import type { Layer } from '@/lib/types'
import { StructuredGridMesh2DGenerator } from '@/lib/geometry/mesh2d/StructuredGridMesh2DGenerator'
import { bindMeshSkin } from '@/lib/mesh2d/skin2d'
import { materializeRenderScene } from '@/lib/render/materializeOverrides'
import { ResourceBudget } from '@/lib/resources/budget/ResourceBudget'
import { createParticleSimulation } from '../simulation/createParticleSimulation'
import { ParticleSceneEnvironment } from './ParticleSceneEnvironment'
import { particleSceneDependencyHash } from './ParticleSceneDependencies'

/** Real editor source fixture with a hidden, translated shape and independent emitter basis. */
function fixture() {
  const emitter = { ...newParticleEmitterLayer(), id: 'emitter', transform: { x: 100, y: 50, scaleX: 2, scaleY: 1, rotationDeg: 0, anchorX: 0, anchorY: 0 } }
  const shape = { ...newRectLayer(), id: 'wall', hidden: true, style: { cornerRadius: 0 }, size: { width: 100, height: 50 }, transform: { x: 200, y: 100, scaleX: 1, scaleY: 1, rotationDeg: 0, anchorX: 0, anchorY: 0 } }
  const unrelated = { ...newRectLayer(), id: 'other' }
  const scene = { ...emptyScene(), layers: [emitter, shape, unrelated] }
  const base = createParticleSimulation('simulation')
  const source = { ...base, colliders: [{ id: 'collider', objectId: shape.id, enabled: true, profile: 'solid2d' as const, thicknessMeters: 0 }] }
  return { scene, source }
}

describe('scene-to-particle world adapters', () => {
  it('converts points/vectors once between explicit SI and anchored emitter coordinates', async () => {
    const { scene, source } = fixture(), budget = new ResourceBudget({ maxBytes: 64 * 1024 ** 2 })
    const environment = new ParticleSceneEnvironment(scene, 'emitter', source, budget)
    await environment.prepare()
    expect(environment.toWorld([1, 1], 0, true)).toEqual([3, 1.5])
    expect(environment.toWorld([1, 1], 0, false)).toEqual([2, 1])
    expect(environment.toLocal([3, 1.5], 0, true)).toEqual([1, 1])
    expect(environment.worldVelocity([1, 1], [2, 3], 0)).toEqual([4, 3])
    expect(environment.localVelocity([3, 1.5], [4, 3], 0)).toEqual([2, 3])
    environment.dispose()
    expect(budget.getSnapshot().chargedBytes).toBe(0)
  })

  it('uses actual hidden geometry and uniform filled triangle samples, without a bounding fallback', async () => {
    const { scene, source } = fixture(), environment = new ParticleSceneEnvironment(scene, 'emitter', source, new ResourceBudget({ maxBytes: 64 * 1024 ** 2 }))
    await environment.prepare()
    const motion = environment.colliders(0, 1 / 60)[0]
    expect(motion.start.kind).toBe('contours2d')
    if (motion.start.kind === 'contours2d') expect(motion.start.contours[0].points).toEqual([{ x: 2, y: 1 }, { x: 3, y: 1 }, { x: 3, y: 1.5 }, { x: 2, y: 1.5 }])
    for (const u of [0.1, 0.3, 0.7, 0.9]) {
      const point = environment.sampleLayer('wall', 'fill', u, 0.4, 0)
      expect(point[0]).toBeGreaterThanOrEqual(2); expect(point[0]).toBeLessThanOrEqual(3)
      expect(point[1]).toBeGreaterThanOrEqual(1); expect(point[1]).toBeLessThanOrEqual(1.5)
    }
    expect(() => environment.sampleLayer('other', 'fill', 0.2, 0.3, 0)).toThrow(/unbound/)
    environment.dispose()
  })

  it('ignores unrelated geometry/paint/visibility but detects bound kinematic source changes', () => {
    const { scene, source } = fixture(), hash = particleSceneDependencyHash(scene, source, 'emitter')
    const unrelated = { ...scene, layers: scene.layers.map(l => l.id === 'other' ? { ...l, transform: { ...l.transform, x: 900 } } : l) }
    expect(particleSceneDependencyHash(unrelated, source, 'emitter')).toBe(hash)
    expect(particleSceneDependencyHash({ ...scene, layers: scene.layers.map(l => ({ ...l, hidden: !l.hidden, opacity: 0.3 })) }, source, 'emitter')).toBe(hash)
    expect(particleSceneDependencyHash({ ...scene, layers: scene.layers.map(l => l.id === 'wall' ? { ...l, transform: { ...l.transform, x: 201 } } : l) }, source, 'emitter')).not.toBe(hash)
  })

  it('rejects a live-skinned collider or an instanced live-skinned emission source before sampling or hashing', () => {
    const { scene, source } = fixture()
    const [emitter, wall] = scene.layers
    const transform = { x: 0, y: 0, scaleX: 1, scaleY: 1, rotationDeg: 0, anchorX: 0, anchorY: 0 }
    const bone: Layer = { ...newRectLayer(), id: 'sibling-bone', transform }
    const mesh: Layer = { ...wall, type: 'mesh2d', transform,
      mesh2d: new StructuredGridMesh2DGenerator().generate({ width: 20, height: 20, columns: 1, rows: 1 }) }
    const skin = bindMeshSkin(mesh, [mesh, bone], [bone.id]).mesh2d!.skin!
    const skinned = { ...mesh, mesh2d: { ...mesh.mesh2d!, skin: { ...skin, vertices: skin.vertices.map(vertex => ({
      ...vertex, influences: [{ boneId: bone.id, weight: 1 }],
    })) } } }
    const posed = { ...bone, transform: { ...transform, x: 25 } }
    const instance: Layer = { ...newRectLayer(), id: 'wall-instance', instanceOf: wall.id }
    const rigged = { ...scene, layers: [emitter, skinned, posed, instance] }
    const visual = materializeRenderScene(rigged, new Map()).layers.find(layer => layer.id === wall.id)!
    expect(visual.mesh2d!.geometry.positions[0] - mesh.mesh2d!.geometry.positions[0]).toBeCloseTo(25)

    const budget = new ResourceBudget({ maxBytes: 64 * 1024 ** 2 })
    expect(() => new ParticleSceneEnvironment(rigged, emitter.id, source, budget)).toThrow(/Particle input wall: live Mesh2D Skin/)
    expect(budget.getSnapshot().chargedBytes).toBe(0)
    const withoutCollider = { ...source, colliders: [] }
    expect(particleSceneDependencyHash(rigged, withoutCollider, emitter.id)).toBe(particleSceneDependencyHash(scene, withoutCollider, emitter.id))
    const emission = { ...withoutCollider, asset: { ...source.asset, parameters: {
      ...source.asset.parameters, emit: { ...source.asset.parameters.emit, sourceLayerId: instance.id },
    } } }
    expect(() => particleSceneDependencyHash(rigged, emission, emitter.id)).toThrow(/Particle input wall-instance: live Mesh2D Skin/)
  })
})
