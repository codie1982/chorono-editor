import type { ChronoScene, Layer } from '@/lib/types'
import { createParticleBakeRecipe, isParticleBakeCurrent, type ParticleBakeRecipe } from '@/lib/particles/bake/ParticleBakeAdapter'
import { assertParticlePlaybackBinding } from '@/lib/particles/simulation/ParticleSceneValidation'
import type { ParticleEmissionPlacement } from '@/lib/particles/simulation/ParticleRuntimeTypes'
import type { Model3DData } from '../types'
import { changeModelParticleSystem, modelEmitterPlacement } from './modelEmitterSource'
import { modelSimulationLayerId, modelSimulationScene } from './modelSimulation'

interface ModelParticleBakeInput {
  readonly scene: ChronoScene
  readonly layer: Layer
  readonly emission: ParticleEmissionPlacement | undefined
}

/** Project a single system and its physical dependencies into the existing particle Bake contract. An unrelated system with an unfinished collider cannot invalidate this selection. */
function modelParticleBakeInput(scene: ChronoScene, data: Model3DData, namespace: string, systemId: string): ModelParticleBakeInput {
  const system = data.simulation?.systems.find(candidate => candidate.id === systemId)
  if (!system) throw new Error('The selected 3D particle system is missing.')
  const physicsScene = modelSimulationScene(scene, { ...data, simulation: { version: 1, systems: [system] } }, namespace)
  const layerId = modelSimulationLayerId(namespace, systemId)
  const layer = physicsScene.layers.find(candidate => candidate.id === layerId)!
  return { scene: physicsScene, layer, emission: modelEmitterPlacement(data, system) }
}

/** Capture an inclusive fixed-tick range and static model-local XYZ metre inputs. The caller owns document lifetime and the Bake job; this does not acquire solver/media resources. */
export function createModelParticleBake(scene: ChronoScene, data: Model3DData, namespace: string, systemId: string,
  firstTick = 0, lastTick?: number, maxBytes?: number): ModelParticleBakeInput & { readonly recipe: ParticleBakeRecipe } {
  const input = modelParticleBakeInput(scene, data, namespace, systemId)
  return { ...input, recipe: createParticleBakeRecipe(input.scene, input.layer, firstTick, lastTick, maxBytes, input.emission) }
}

/** Reject changed graph, geometry or previous applied generation, including deleted targets and invalid drafts. */
export function isModelParticleBakeCurrent(scene: ChronoScene, data: Model3DData, namespace: string, systemId: string, recipe: ParticleBakeRecipe): boolean {
  try {
    const input = modelParticleBakeInput(scene, data, namespace, systemId)
    return recipe.layerId === input.layer.id && isParticleBakeCurrent(input.scene, recipe, input.emission)
  } catch { return false }
}

/** Bind a committed job to its permanent asset. Call in the same history command that publishes the asset, after validating the current recipe and holding its bytes. Competing accepted generations are rejected again here. */
export function applyModelParticleBake(data: Model3DData, systemId: string, recipe: ParticleBakeRecipe, assetId: string, generationId: string): Model3DData {
  return changeModelParticleSystem(data, systemId, system => {
    if ((system.playback?.generationId ?? null) !== recipe.previousGenerationId) throw new Error('The applied 3D particle generation has changed.')
    const playback = { version: 1 as const, assetId, generationId, enabled: true, sourceHash: recipe.sourceHash, dependencyHash: recipe.dependencyHash,
      ...(recipe.parameterTimelineHash ? { parameterTimelineHash: recipe.parameterTimelineHash } : {}) }
    assertParticlePlaybackBinding(playback)
    return { ...system, playback }
  })
}

/** Remove the applied generation through the owner’s history command. Callers release an unreferenced asset after updating model bindings. */
export function clearModelParticleBake(data: Model3DData, systemId: string): Model3DData {
  return changeModelParticleSystem(data, systemId, system => system.playback ? { ...system, playback: undefined } : system)
}
