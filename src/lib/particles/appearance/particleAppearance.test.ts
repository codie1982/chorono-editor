import { expect, it } from 'vitest'
import { AssetIndex } from '../../asset/AssetIndex'
import { remapCloneLayerReferences } from '../../clone/CloneReferenceRemapper'
import { parseSceneJson } from '../../format/scene/SceneJsonConverter'
import { particle2DFixture } from '../__tests__/particle2DFixture'
import { createParticleBakeRecipe } from '../bake/ParticleBakeAdapter'
import type { ParticleRenderingConfig } from '../types'
import { particleDisplayCounts, selectParticleDisplay } from './particleDisplaySelection'
import { isParticleVectorPrototypeLayer, particleVectorPaths } from './particlePrototypeSource'

it('ranks uint64 particle IDs stably, keeps paint order, and counts only live submissions', () => {
  const particles = ['1', '2', '3', '4', '5', '6', '7', '8', '9007199254740992', '9007199254740993', '0']
    .map(particleId => Object.freeze({ particleId, alive: particleId !== '0' }))
  const limits = { viewport: 3, final: 6 }
  // Seed 42, independent uint32 FNV-1a + one LCG oracle: ranks 482200348 (1),
  // 1071968493 (8) and 1371107731 (6) are the lowest, painted in frame order.
  expect(selectParticleDisplay(particles, 42, limits).map(particle => particle.particleId)).toEqual(['1', '6', '8'])
  expect(selectParticleDisplay(particles, 42, limits, true).map(particle => particle.particleId))
    .toEqual(['1', '2', '6', '7', '8', '9007199254740993'])
  expect(selectParticleDisplay([...particles].reverse(), 42, limits).map(particle => particle.particleId)).toEqual(['8', '6', '1'])
  expect(selectParticleDisplay(particles, 42, { viewport: 0, final: 4096 })).toEqual([])
  expect(selectParticleDisplay(particles, 42)).toEqual(particles.slice(0, 10))
  expect(particleDisplayCounts(particles, limits)).toEqual({
    alive: 10,
    viewport: { capacity: 3, submitted: 3, dropped: 7 },
    final: { capacity: 6, submitted: 6, dropped: 4 },
  })
})

it('keeps portable style and asset ownership out of the physical bake identity', () => {
  const original = particle2DFixture(4), [wall, layer] = original.layers, config = layer.particleEmitter!
  const rendering: ParticleRenderingConfig = { ...config.rendering, prototype: { kind: 'image', assetId: 'art' }, displayLimits: { viewport: 1, final: 4 } }
  const styled = { ...layer, particleEmitter: { ...config, rendering } }
  const input = { ...original, layers: [wall, styled], assets: [{ id: 'art', name: 'Art', type: 'image', url: 'data:image/png;base64,AA==' }] }
  const reopened = parseSceneJson(JSON.stringify(input), true)
  expect(reopened.layers[1].particleEmitter?.rendering).toEqual(rendering)
  const uses = new AssetIndex()
  uses.build(reopened.layers)
  expect(uses.getLayerIds('art')).toEqual([layer.id])
  const recipe = createParticleBakeRecipe(original, layer, 0, 6)
  expect(createParticleBakeRecipe(reopened, reopened.layers[1], 0, 6)).toEqual(recipe)
  const simulation = config.simulation!
  const physicallyChanged = { ...styled, particleEmitter: { ...config, rendering, simulation: {
    ...simulation, settings: { ...simulation.settings, maxParticles: simulation.settings.maxParticles + 1 },
  } } }
  expect(createParticleBakeRecipe({ ...reopened, layers: [wall, physicallyChanged] }, physicallyChanged, 0, 6).sourceHash).not.toBe(recipe.sourceHash)
  const invalid = { ...styled.particleEmitter, rendering: { ...rendering, displayLimits: { viewport: 1, final: 4097 } } }
  expect(() => parseSceneJson(JSON.stringify({ ...input, layers: [{ ...styled, particleEmitter: invalid }] }))).toThrow(/display limits/)
})

it('borrows hidden intrinsic vector geometry and remaps only a cloned source layer ID', () => {
  const [wall, layer] = particle2DFixture().layers
  const hiddenSource = { ...wall, hidden: true }
  expect(isParticleVectorPrototypeLayer(hiddenSource)).toBe(true)
  expect(particleVectorPaths(hiddenSource).fillPath?.commands).toEqual([
    { type: 'M', x: 0, y: 0 }, { type: 'L', x: 10, y: 0 }, { type: 'L', x: 10, y: 220 }, { type: 'L', x: 0, y: 220 }, { type: 'Z' },
  ])
  expect(isParticleVectorPrototypeLayer({ ...hiddenSource, effects: { blur: 2 } })).toBe(false)
  const config = layer.particleEmitter!
  const emitter = { ...layer, particleEmitter: { ...config, rendering: { ...config.rendering, prototype: { kind: 'sceneLayer' as const, layerId: wall.id } } } }
  expect(remapCloneLayerReferences(emitter, { [wall.id]: 'copied-wall' }).particleEmitter?.rendering.prototype)
    .toEqual({ kind: 'sceneLayer', layerId: 'copied-wall' })
})
