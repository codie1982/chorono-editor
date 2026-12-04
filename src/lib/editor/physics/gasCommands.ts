import { DEFAULT_TRANSFORM } from '@/lib/defaults'
import { assertPhysicsWorld, physicsWorldSettings } from '@/lib/physics/worldAuthoring'
import { assertPhysicsGas, GAS_DEFAULT_COLOR, isGasOutput, newPhysicsGas, type GasPlaybackBinding } from '@/lib/simulation/gas/PhysicsGasAuthoring'
import { isPhysicsGasBakeCurrent, type PhysicsGasBakeRecipe } from '@/lib/simulation/gas/PhysicsGasBake'
import type { Asset, ChronoScene, Layer } from '@/lib/types'
import type { PhysicsGasAuthoring, PhysicsWorldAuthoring } from '@/lib/types/physics'
import type { EditorCommand } from '../commands-keyframe'
import { makeAddLayerCmd, makeDeleteLayerCmd } from '../commands-layer'
import { makeAddLayerToTimelineCmd } from '../commands-timeline'
import { editSimulationSource, placeSimulationLayer, removeOrphanSimulationClip, requiredSimulationWorld } from './SimulationLayerCommands'

/** Add a bounded Smoke source and display layer in one document transaction. */
export function makeAddPhysicsGasCmd(id = 'smoke-' + crypto.randomUUID()): EditorCommand {
  return editSimulationSource('Add Smoke', scene => {
    const world = requiredSimulationWorld(scene, 'Smoke'), layerId = id + '-output'
    if (scene.layers.some(layer => layer.id === layerId)) throw new Error('Smoke output layer already exists.')
    const gas = newPhysicsGas(id, layerId, scene.composition)
    const { x, y, width, height } = gas.domainPx
    const layer: Layer = { id: layerId, name: 'Smoke ' + ((world.gases?.length ?? 0) + 1), type: 'particleEmitter',
      simulationOutput: 'gas', transform: { ...DEFAULT_TRANSFORM, x, y }, size: { width, height },
      opacity: 1, style: { fill: { type: 'solid', color: GAS_DEFAULT_COLOR } } }
    const next = makeAddLayerCmd(layer).execute(withGases(scene, world, [...(world.gases ?? []), gas]))
    const timelineId = physicsWorldSettings(scene).timelineId
    return scene.timelines.some(timeline => timeline.id === timelineId && timeline.layerIds !== undefined)
      ? makeAddLayerToTimelineCmd(timelineId, layerId).execute(next) : next
  })
}

/** Apply a validated source edit while keeping an older accepted field intact. */
export function makeUpdatePhysicsGasCmd(gas: PhysicsGasAuthoring): EditorCommand {
  assertPhysicsGas(gas)
  const captured = structuredClone(gas)
  return editSimulationSource('Edit Smoke', scene => {
    const world = requiredSimulationWorld(scene, 'Smoke'), previous = requiredGas(world, gas.id)
    if (previous.layerId !== gas.layerId) throw new Error('Smoke output identity cannot change.')
    const next = withGases(scene, world, world.gases!.map(item => item.id === gas.id ? captured : item))
    return { ...next, layers: next.layers.map(layer => layer.id === gas.layerId && !layer.gasPlayback
      ? placeSimulationLayer(layer, previous.domainPx, gas.domainPx) : layer) }
  })
}

/** Remove explicit membership and delete its owned visual with ordinary layer history. */
export function makeRemovePhysicsGasCmd(id: string): EditorCommand {
  return editSimulationSource('Remove Smoke Setup', scene => {
    const world = requiredSimulationWorld(scene, 'Smoke'), gas = requiredGas(world, id)
    const layer = scene.layers.find(item => item.id === gas.layerId)
    const next = withGases(scene, world, world.gases!.filter(item => item.id !== id))
    return isGasOutput(layer) ? makeDeleteLayerCmd(layer).execute(removeOrphanSimulationClip(next, layer, 'gasPlayback', 'gasPlayback')) : next
  })
}

/** Publish only a complete, current generation and preserve its portable
 * field size and source-local placement. */
export function makeApplyPhysicsGasBakeCmd(recipe: PhysicsGasBakeRecipe, asset: Asset): EditorCommand {
  if (asset.type !== 'gasPlayback' || !asset.id) throw new Error('Invalid Smoke bake asset.')
  return editSimulationSource('Bake Smoke', scene => {
    if (!isPhysicsGasBakeCurrent(scene, recipe)) throw new Error('The Smoke source changed. Prepare a new preview.')
    if (scene.assets.some(item => item.id === asset.id)) throw new Error('Smoke asset ID already exists.')
    const layer = scene.layers.find(item => item.id === recipe.layerId)!
    const { x, y } = recipe.gas.domainPx
    const gasPlayback: GasPlaybackBinding = { schemaVersion: 1, assetId: asset.id, recipeHash: recipe.source.revision,
      generationId: recipe.source.revision, startTimeMs: recipe.world.startTimeMs, originPx: { x, y },
      ...(recipe.solverVersion === 2 ? { solverVersion: 2 } : {}) }
    const next = removeOrphanSimulationClip(scene, layer, 'gasPlayback', 'gasPlayback')
    return { ...next, assets: [...next.assets, asset], layers: next.layers.map(item => item.id !== layer.id ? item : {
      ...placeSimulationLayer(item, item.gasPlayback?.originPx ?? recipe.gas.domainPx, recipe.gas.domainPx), gasPlayback,
    }) }
  })
}

/** Clear this output's accepted field and return its bounds to the draft source. */
export function makeClearPhysicsGasBakeCmd(id: string): EditorCommand {
  return editSimulationSource('Clear Smoke Bake', scene => {
    const gas = requiredGas(requiredSimulationWorld(scene, 'Smoke'), id)
    const layer = scene.layers.find(item => item.id === gas.layerId)
    if (!layer?.gasPlayback) throw new Error('This Smoke source has no applied bake.')
    const origin = layer.gasPlayback.originPx
    const next = removeOrphanSimulationClip(scene, layer, 'gasPlayback', 'gasPlayback')
    return { ...next, layers: next.layers.map(item => item.id === layer.id
      ? { ...placeSimulationLayer(item, origin, gas.domainPx), gasPlayback: undefined } : item) }
  })
}

function requiredGas(world: PhysicsWorldAuthoring, id: string): PhysicsGasAuthoring {
  const gas = world.gases?.find(item => item.id === id)
  if (!gas) throw new Error('Choose a Smoke source in this Physics Scene.')
  return gas
}

function withGases(scene: ChronoScene, world: PhysicsWorldAuthoring, gases: readonly PhysicsGasAuthoring[]): ChronoScene {
  const next = { ...world, gases }
  assertPhysicsWorld(next)
  return { ...scene, physics: { ...scene.physics!, world: next } }
}
