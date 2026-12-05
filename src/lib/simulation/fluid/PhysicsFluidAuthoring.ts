import type { ChronoScene, Layer } from '@/lib/types'
import type { PhysicsFluidAuthoring } from '@/lib/types/physics'
import { MAX_FLUID_ITERATIONS, MAX_FLUID_PARTICLES } from './FluidLimits'
import { assertFluidSurfaceSettings } from './surface/FluidSurfaceSettings'
import {
  isSimulationLayerPlayback, isSimulationRegion, simulationId, simulationRange, simulationRegionContains,
  type SimulationLayerPlaybackBinding,
} from '../SimulationLayerPlayback'

export const MAX_PHYSICS_FLUIDS = 16
export const FLUID_DEFAULT_COLOR = '#38bdf8'

/** Portable layer binding. Source/solver identity remains valid after a
 * display style edit or import into a document with different world settings. */
export type FluidPlaybackBinding = SimulationLayerPlaybackBinding

/** Place a modest default fluid tank and a top-side emitter in composition
 * pixels. The associated layer and the world remain the only source owners. */
export function newPhysicsFluid(id: string, layerId: string, composition: ChronoScene['composition']): PhysicsFluidAuthoring {
  const width = Math.max(48, Math.min(320, Math.round(composition.width * .6)))
  const height = Math.max(48, Math.min(220, Math.round(composition.height * .55)))
  const x = Math.max(0, Math.min(32768 - width, Math.round((composition.width - width) / 2)))
  const y = Math.max(0, Math.min(32768 - height, Math.round((composition.height - height) / 2)))
  return { schemaVersion: 1, id, layerId, boundsPx: { x, y, width, height },
    emitterPx: { x: x + 8, y: y + 8, width: Math.min(width - 16, 104), height: Math.min(height - 16, 56),
      rate: 12, initialCount: 12, seed: 42 }, spacingPx: 8, restDensityKgM2: 1000, iterations: 5 }
}

/** Reject invalid or unbounded regions before allocation. Both source regions
 * must lie inside the container. Solver-space validation happens after SI conversion. */
export function assertPhysicsFluid(fluid: PhysicsFluidAuthoring): void {
  if (!fluid || fluid.schemaVersion !== 1 || !simulationId(fluid.id) || !simulationId(fluid.layerId)) {
    throw new Error('Invalid Liquid source identity.')
  }
  const { boundsPx, emitterPx, drainPx, spacingPx } = fluid
  if (!isSimulationRegion(boundsPx) || !isSimulationRegion(emitterPx) || drainPx !== undefined && !isSimulationRegion(drainPx)
    || !simulationRegionContains(boundsPx, emitterPx) || drainPx && !simulationRegionContains(boundsPx, drainPx)) {
    throw new RangeError('Keep the emitter and drain inside the Liquid container.')
  }
  if (!simulationRange(spacingPx, 1, 512) || 2 * spacingPx > Math.min(boundsPx.width, boundsPx.height)
    || !simulationRange(fluid.restDensityKgM2, .01, 10000) || !integer(fluid.iterations, 1, MAX_FLUID_ITERATIONS)
    || !simulationRange(emitterPx.rate, 0, 512) || !integer(emitterPx.initialCount, 0, MAX_FLUID_PARTICLES)
    || !integer(emitterPx.seed, 0, 0xffffffff)) throw new RangeError('Liquid density, spacing, iterations or emitter values are out of range.')
}

/** Derived visual profile reuses the existing particle layer stack, selection
 * and compositing. Source-world pixels are stored in layer-local coordinates. */
export function isLiquidOutput(layer: Layer | undefined): layer is Layer & { readonly simulationOutput: 'liquid' } {
  return !!layer && layer.type === 'particleEmitter' && layer.simulationOutput === 'liquid' && !layer.particleEmitter
}

/** Validate metadata only. The asset service validates the actual packed
 * frame and event bytes when the selected frame needs them. */
export function assertSceneFluidBindings(scene: Pick<ChronoScene, 'layers' | 'assets'>): void {
  const assets = new Map(scene.assets?.map(asset => [asset.id, asset.type]))
  for (const layer of scene.layers) {
    if (layer.fluidSurface !== undefined) {
      if (!isLiquidOutput(layer)) throw new Error('Metaball settings belong to a Liquid output.')
      assertFluidSurfaceSettings(layer.fluidSurface)
    }
    const binding = layer.fluidPlayback
    if (binding === undefined) continue
    if (!isLiquidOutput(layer) || !isSimulationLayerPlayback(binding, assets, 'fluidPlayback')) {
      throw new Error('Invalid Liquid playback reference.')
    }
  }
}

function integer(value: number, min: number, max: number): boolean {
  return Number.isSafeInteger(value) && simulationRange(value, min, max)
}
