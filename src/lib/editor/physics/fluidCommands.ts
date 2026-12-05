import { DEFAULT_TRANSFORM } from '@/lib/defaults'
import { assertPhysicsWorld, physicsWorldSettings } from '@/lib/physics/worldAuthoring'
import {
  assertPhysicsFluid, FLUID_DEFAULT_COLOR, isLiquidOutput, newPhysicsFluid, type FluidPlaybackBinding,
} from '@/lib/simulation/fluid/PhysicsFluidAuthoring'
import { isPhysicsFluidBakeCurrent, type PhysicsFluidBakeRecipe } from '@/lib/simulation/fluid/PhysicsFluidBake'
import type { Asset, ChronoScene, Layer } from '@/lib/types'
import type { PhysicsFluidAuthoring, PhysicsWorldAuthoring } from '@/lib/types/physics'
import type { EditorCommand } from '../commands-keyframe'
import { makeAddLayerCmd, makeDeleteLayerCmd } from '../commands-layer'
import { makeAddLayerToTimelineCmd } from '../commands-timeline'
import { editSimulationSource, placeSimulationLayer, removeOrphanSimulationClip, requiredSimulationWorld } from './SimulationLayerCommands'

/** Add one explicit Liquid recipe and its ordinary renderable output layer.
 * Preserve implicit timeline memberships for legacy compositions. */
export function makeAddPhysicsFluidCmd(id = 'liquid-' + crypto.randomUUID()): EditorCommand {
  return editSimulationSource('Add Liquid', scene => {
    const world = requiredSimulationWorld(scene, 'Liquid')
    const layerId = id + '-output'
    if (scene.layers.some(layer => layer.id === layerId)) throw new Error('Liquid output layer already exists.')
    const fluid = newPhysicsFluid(id, layerId, scene.composition)
    const { x, y, width, height } = fluid.boundsPx
    const layer: Layer = {
      id: layerId, name: 'Liquid ' + ((world.fluids?.length ?? 0) + 1), type: 'particleEmitter',
      simulationOutput: 'liquid', transform: { ...DEFAULT_TRANSFORM, x, y }, size: { width, height },
      opacity: 1, style: { fill: { type: 'solid', color: FLUID_DEFAULT_COLOR } },
    }
    const next = makeAddLayerCmd(layer).execute(withFluids(scene, world, [...(world.fluids ?? []), fluid]))
    const timelineId = physicsWorldSettings(scene).timelineId
    return scene.timelines.some(timeline => timeline.id === timelineId && timeline.layerIds !== undefined)
      ? makeAddLayerToTimelineCmd(timelineId, layerId).execute(next) : next
  })
}

/** Source edits preserve the previously accepted generation. Its bounds
 * and placement update only when it is replaced by an explicit Apply. */
export function makeUpdatePhysicsFluidCmd(fluid: PhysicsFluidAuthoring): EditorCommand {
  assertPhysicsFluid(fluid)
  const captured = structuredClone(fluid)
  return editSimulationSource('Edit Liquid', scene => {
    const world = requiredSimulationWorld(scene, 'Liquid')
    const previous = requiredFluid(world, fluid.id)
    if (previous.layerId !== fluid.layerId) throw new Error('Liquid output identity cannot change.')
    const next = withFluids(scene, world, world.fluids!.map(item => item.id === fluid.id ? captured : item))
    return { ...next, layers: next.layers.map(layer => layer.id === fluid.layerId && !layer.fluidPlayback
      ? placeSimulationLayer(layer, previous.boundsPx, captured.boundsPx) : layer) }
  })
}

/** Explicit setup removal deletes the owned output with ordinary layer
 * semantics and releases any unshared generation from the live document. */
export function makeRemovePhysicsFluidCmd(id: string): EditorCommand {
  return editSimulationSource('Remove Liquid Setup', scene => {
    const world = requiredSimulationWorld(scene, 'Liquid'), fluid = requiredFluid(world, id)
    const layer = scene.layers.find(item => item.id === fluid.layerId)
    const next = withFluids(scene, world, world.fluids!.filter(item => item.id !== id))
    if (!isLiquidOutput(layer)) return next
    return makeDeleteLayerCmd(layer).execute(removeOrphanSimulationClip(next, layer, 'fluidPlayback', 'fluidPlayback'))
  })
}

/** Publish only a current complete generation. Undo/redo pins the same
 * asset bytes and restores placement and prior binding atomically. */
export function makeApplyPhysicsFluidBakeCmd(recipe: PhysicsFluidBakeRecipe, asset: Asset): EditorCommand {
  if (asset.type !== 'fluidPlayback' || !asset.id) throw new Error('Invalid Liquid bake asset.')
  return editSimulationSource('Bake Liquid', scene => {
    if (!isPhysicsFluidBakeCurrent(scene, recipe)) throw new Error('The Liquid source changed. Prepare a new preview.')
    if (scene.assets.some(item => item.id === asset.id)) throw new Error('Liquid asset ID already exists.')
    const layer = scene.layers.find(item => item.id === recipe.layerId)!
    const { x, y } = recipe.fluid.boundsPx
    const fluidPlayback: FluidPlaybackBinding = { schemaVersion: 1, assetId: asset.id, recipeHash: recipe.source.revision,
      generationId: recipe.source.revision, startTimeMs: recipe.world.startTimeMs, originPx: { x, y } }
    const next = removeOrphanSimulationClip(scene, layer, 'fluidPlayback', 'fluidPlayback')
    return { ...next, assets: [...next.assets, asset], layers: next.layers.map(item => item.id !== layer.id ? item : {
      ...placeSimulationLayer(item, item.fluidPlayback?.originPx ?? recipe.fluid.boundsPx, recipe.fluid.boundsPx), fluidPlayback,
    }) }
  })
}

/** Clear the accepted playback while preserving the source and layer. */
export function makeClearPhysicsFluidBakeCmd(id: string): EditorCommand {
  return editSimulationSource('Clear Liquid Bake', scene => {
    const fluid = requiredFluid(requiredSimulationWorld(scene, 'Liquid'), id)
    const layer = scene.layers.find(item => item.id === fluid.layerId)
    if (!layer?.fluidPlayback) throw new Error('This Liquid has no applied bake.')
    const next = removeOrphanSimulationClip(scene, layer, 'fluidPlayback', 'fluidPlayback')
    const origin = layer.fluidPlayback.originPx
    return { ...next, layers: next.layers.map(item => item.id === layer.id
      ? { ...placeSimulationLayer(item, origin, fluid.boundsPx), fluidPlayback: undefined } : item) }
  })
}

function requiredFluid(world: PhysicsWorldAuthoring, id: string): PhysicsFluidAuthoring {
  const fluid = world.fluids?.find(item => item.id === id)
  if (!fluid) throw new Error('Choose a Liquid source in this Physics Scene.')
  return fluid
}

function withFluids(scene: ChronoScene, world: PhysicsWorldAuthoring, fluids: readonly PhysicsFluidAuthoring[]): ChronoScene {
  const next = { ...world, fluids }
  assertPhysicsWorld(next)
  return { ...scene, physics: { ...scene.physics!, world: next } }
}
