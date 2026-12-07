import Ajv from 'ajv'
import type { ActionRegistry } from '@/lib/ai/ActionRegistry'
import type { Vec2 } from '@/lib/geometry/CoordinateSystem'
import type { Mesh2DPinPreset } from '@/lib/mesh2d/Mesh2DAuthoring'
import { assertLayerAncestors } from '@/lib/scene/hierarchy/assertLayerAncestors'
import { assertFluidSurfaceSettings, defaultFluidSurfaceSettings, type FluidSurfaceSettings } from '@/lib/simulation/fluid/surface/FluidSurfaceSettings'
import { assertGasLook, DEFAULT_FLAME_LOOK, DEFAULT_GAS_LOOK, type FlameLook, type GasLook } from '@/lib/simulation/gas/PhysicsGasAuthoring'
import type { ChronoScene } from '@/lib/types'
import type { PhysicsClothAuthoring, PhysicsFlameCombustion, PhysicsFluidAuthoring, PhysicsGasAuthoring, PhysicsRopeAuthoring } from '@/lib/types/physics'
import type { EditorCommand } from '../commands-keyframe'
import { makeUpdateLayerCmd } from '../commands-layer'
import { makeAddPhysicsClothCmd, makeClearPhysicsClothBakeCmd, makeRemovePhysicsClothCmd, makeSetPhysicsClothPinsCmd, makeUpdatePhysicsClothCmd } from './clothCommands'
import { makeAddPhysicsFluidCmd, makeClearPhysicsFluidBakeCmd, makeRemovePhysicsFluidCmd, makeUpdatePhysicsFluidCmd } from './fluidCommands'
import { makeAddPhysicsGasCmd, makeClearPhysicsGasBakeCmd, makeRemovePhysicsGasCmd, makeUpdatePhysicsGasCmd } from './gasCommands'
import { makeClearPhysicsRopeBakeCmd, makeCreatePhysicsRopeCmd, makeRemovePhysicsRopeCmd, makeUpdatePhysicsRopeCmd } from './ropeCommands'
import { simulationFamilyOperationSchema } from './SimulationFamilySchema'

export type SimulationFamily = 'rope' | 'cloth' | 'liquid' | 'smoke'
export type SimulationFamilyBakeRequest = { readonly family: SimulationFamily; readonly id: string }
type SourceFields<T> = Omit<T, 'schemaVersion' | 'id' | 'layerId'>
type SourceEdit<F, S> = { family: F; kind: 'update'; id: string; settings: S }
type SourceRemoval = { family: SimulationFamily; id: string } & ({ kind: 'remove' } | { kind: 'clearBake' })
type SimulationFamilyOperation = SourceRemoval
  | { family: 'rope'; kind: 'add'; id: string; startPx: Vec2; endPx: Vec2 }
  | SourceEdit<'rope', Partial<Omit<SourceFields<PhysicsRopeAuthoring>, 'restLengthPx'>> & { restLengthPx?: number | null }>
  | { family: 'cloth'; kind: 'add'; id: string; layerId: string }
  | SourceEdit<'cloth', Partial<Omit<SourceFields<PhysicsClothAuthoring>, 'pinTargetLayerId'>> & { pinTargetLayerId?: string | null }>
  | { family: 'cloth'; kind: 'pins'; id: string; preset: Mesh2DPinPreset | 'none' }
  | { family: 'liquid'; kind: 'add'; id: string }
  | SourceEdit<'liquid', Partial<Omit<SourceFields<PhysicsFluidAuthoring>, 'drainPx'>> & { drainPx?: PhysicsFluidAuthoring['drainPx'] | null }>
  | { family: 'liquid'; kind: 'surface'; id: string; settings: Partial<Omit<FluidSurfaceSettings, 'schemaVersion'>> }
  | { family: 'smoke'; kind: 'add'; id: string }
  | SourceEdit<'smoke', Partial<Omit<SourceFields<PhysicsGasAuthoring>, 'combustion'>>>
  | { family: 'smoke'; kind: 'combustion'; id: string; settings: PhysicsFlameCombustion | null }
  | { family: 'smoke'; kind: 'look'; id: string; settings: Partial<Omit<GasLook, 'schemaVersion' | 'flame'>> & { flame?: Partial<FlameLook> } }

const ajv = new Ajv({ strict: false })
const validate = ajv.compile<SimulationFamilyOperation>(simulationFamilyOperationSchema)
const removals = {
  rope: { remove: makeRemovePhysicsRopeCmd, clearBake: makeClearPhysicsRopeBakeCmd },
  cloth: { remove: makeRemovePhysicsClothCmd, clearBake: makeClearPhysicsClothBakeCmd },
  liquid: { remove: makeRemovePhysicsFluidCmd, clearBake: makeClearPhysicsFluidBakeCmd },
  smoke: { remove: makeRemovePhysicsGasCmd, clearBake: makeClearPhysicsGasBakeCmd },
}

/** Map a validated transport edit to the ordinary Physics Scene commands. Joint and region
 * coordinates are in composition pixels. Optional null settings clear the authored field. */
export function makeSimulationFamilyCommand(scene: ChronoScene, operation: unknown): EditorCommand {
  if (!validate(operation)) throw new Error('Invalid simulation operation: ' + ajv.errorsText(validate.errors))
  const { id } = operation
  if (operation.kind === 'remove' || operation.kind === 'clearBake') return removals[operation.family][operation.kind](id)
  if (operation.kind === 'add') {
    if (operation.family === 'rope') return makeCreatePhysicsRopeCmd(operation.startPx, operation.endPx, { ropeId: id, layerId: id + '-output' })
    if (operation.family === 'cloth') return makeAddPhysicsClothCmd(operation.layerId, id)
    return operation.family === 'liquid' ? makeAddPhysicsFluidCmd(id) : makeAddPhysicsGasCmd(id)
  }
  const world = scene.physics?.world
  if (!world) throw new Error('Create a Physics Scene first.')
  if (operation.family === 'rope') {
    const previous = requireSource(world.ropes, id)
    const { restLengthPx, ...patch } = operation.settings
    return makeUpdatePhysicsRopeCmd({ ...previous, ...patch,
      ...(restLengthPx !== undefined && { restLengthPx: restLengthPx ?? undefined }),
    })
  }
  if (operation.family === 'cloth') {
    const previous = requireSource(world.cloths, id)
    if (operation.kind === 'pins') return makeSetPhysicsClothPinsCmd(id, operation.preset)
    const { pinTargetLayerId, ...patch } = operation.settings
    return makeUpdatePhysicsClothCmd({ ...previous, ...patch,
      ...(pinTargetLayerId !== undefined && { pinTargetLayerId: pinTargetLayerId ?? undefined }),
    })
  }
  if (operation.family === 'liquid') {
    const previous = requireSource(world.fluids, id)
    if (operation.kind === 'surface') {
      const layer = scene.layers.find(item => item.id === previous.layerId)
      if (layer?.simulationOutput !== 'liquid') throw new Error('The Liquid output layer is missing.')
      assertLayerAncestors(scene, layer, { editable: true })
      const fluidSurface = { ...(layer.fluidSurface ?? defaultFluidSurfaceSettings(previous.spacingPx)), ...operation.settings }
      assertFluidSurfaceSettings(fluidSurface)
      return makeUpdateLayerCmd(layer.id, { fluidSurface }, layer)
    }
    const { drainPx, ...patch } = operation.settings
    return makeUpdatePhysicsFluidCmd({ ...previous, ...patch,
      ...(drainPx !== undefined && { drainPx: drainPx ?? undefined }),
    })
  }
  const previous = requireSource(world.gases, id)
  if (operation.kind === 'update') return makeUpdatePhysicsGasCmd({ ...previous, ...operation.settings })
  if (operation.kind === 'combustion') return makeUpdatePhysicsGasCmd({ ...previous, combustion: operation.settings ?? undefined })
  const layer = scene.layers.find(item => item.id === previous.layerId)
  if (layer?.simulationOutput !== 'gas') throw new Error('The Smoke output layer is missing.')
  assertLayerAncestors(scene, layer, { editable: true })
  const look = layer.gasLook ?? DEFAULT_GAS_LOOK
  const { flame, ...patch } = operation.settings
  const gasLook = { ...look, ...patch, ...(flame && { flame: { ...(look.flame ?? DEFAULT_FLAME_LOOK), ...flame } }) }
  assertGasLook(gasLook)
  return makeUpdateLayerCmd(layer.id, { gasLook }, layer)
}

function requireSource<T extends { id: string }>(sources: readonly T[] | undefined, id: string): T {
  const source = sources?.find(item => item.id === id)
  if (!source) throw new Error('Choose a current simulation source.')
  return source
}

/** MCP and QuickJS share one transport schema and one set of native write commands. */
export function registerSimulationFamilyActions(registry: ActionRegistry): void {
  registry.register({
    id: 'physics.simulation.edit', toolName: 'edit_physics_simulation',
    description: 'Edit an explicit Rope, Cloth, Liquid, or Smoke source. Cloth can use mesh pins. Metaball surface and Smoke/Flame look are render settings; Flame combustion is a separate Smoke source setting. Use get_physics_world for source IDs.',
    parameters: { type: 'object', properties: { operation: simulationFamilyOperationSchema }, required: ['operation'] },
    toCommand: ({ operation }: { operation: unknown }, scene) => makeSimulationFamilyCommand(scene, operation),
  })
}
