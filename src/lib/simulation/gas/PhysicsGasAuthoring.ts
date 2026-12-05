import { parseAnimatableColor } from '@/lib/color/ColorValue'
import type { ChronoScene, Layer } from '@/lib/types'
import type { PhysicsFlameCombustion, PhysicsGasAuthoring } from '@/lib/types/physics'
import {
  isSimulationLayerPlayback, isSimulationRegion, simulationId, simulationRange, simulationRegionContains,
  type SimulationLayerPlaybackBinding,
} from '../SimulationLayerPlayback'

export const MAX_PHYSICS_GASES = 16
export const GAS_DEFAULT_COLOR = '#65738a'

export interface GasPlaybackBinding extends SimulationLayerPlaybackBinding {
  /** Existing portable Smoke bindings may omit their v1 version. */
  readonly solverVersion?: 1 | 2
}

/** Artistic radiance-to-display controls independent of fuel and ignition. */
export interface FlameLook {
  readonly color: string
  readonly gain: number
}

/** A separate optical material for the planar display slab. Mass extinction
 * is m²/kg, depth is m. Physical concentrations remain unchanged. */
export interface GasLook {
  readonly schemaVersion: 1
  readonly extinctionM2Kg: number
  readonly depthM: number
  readonly flame?: FlameLook
}

export const DEFAULT_GAS_LOOK: GasLook = Object.freeze({ schemaVersion: 1, extinctionM2Kg: 3, depthM: .5 })
export const DEFAULT_FLAME_LOOK: FlameLook = Object.freeze({ color: '#fb923c', gain: 1 })
export const DEFAULT_FLAME_COMBUSTION: PhysicsFlameCombustion = Object.freeze({
  fuelPerSecond: .7, ignitionK: 360, burnRate: 5, heatReleaseK: 1300, smokeYield: .12,
})

/** Place a compact warm source near the bottom of a bounded display domain. */
export function newPhysicsGas(id: string, layerId: string, composition: ChronoScene['composition']): PhysicsGasAuthoring {
  const width = Math.max(48, Math.min(320, Math.round(composition.width * .6)))
  const height = Math.max(48, Math.min(240, Math.round(composition.height * .6)))
  const x = Math.max(0, Math.min(32768 - width, Math.round((composition.width - width) / 2)))
  const y = Math.max(0, Math.min(32768 - height, Math.round((composition.height - height) / 2)))
  const emitterWidth = Math.min(64, width / 2)
  return { schemaVersion: 1, id, layerId, domainPx: { x, y, width, height },
    emitterPx: { x: x + (width - emitterWidth) / 2, y: y + height - 36, width: emitterWidth, height: 24 },
    cellSizePx: 12, smokePerSecond: 1.3, heatPerSecond: 110, emitterVelocityX: 0, emitterVelocityY: -35,
    ambientK: 293.15, thermalLift: .022, smokeWeight: .08, smokeDecay: .15, cooling: .35, openTop: true }
}

/** Validate source bounds, world-pixel velocities, SI rates and Kelvin before
 * resolving timeline or external static geometry. */
export function assertPhysicsGas(gas: PhysicsGasAuthoring): void {
  if (!gas || gas.schemaVersion !== 1 || !simulationId(gas.id) || !simulationId(gas.layerId)
    || typeof gas.openTop !== 'boolean' || !isSimulationRegion(gas.domainPx)
    || !isSimulationRegion(gas.emitterPx) || !simulationRegionContains(gas.domainPx, gas.emitterPx)) {
    throw new Error('Keep the Smoke emitter inside a valid gas domain.')
  }
  const ranges = [[gas.cellSizePx, 2, 64], [gas.smokePerSecond, 0, 20], [gas.heatPerSecond, 0, 4000],
    [gas.emitterVelocityX, -4096, 4096], [gas.emitterVelocityY, -4096, 4096], [gas.ambientK, 1, 2000],
    [gas.thermalLift, 0, 2], [gas.smokeWeight, 0, 50], [gas.smokeDecay, 0, 20], [gas.cooling, 0, 20]] as const
  if (!ranges.every(([value, min, max]) => simulationRange(value, min, max))
    || Math.min(gas.domainPx.width, gas.domainPx.height) < gas.cellSizePx * 2) {
    throw new RangeError('Gas cell size, emitter rates or field coefficients are out of range.')
  }
  if (gas.combustion !== undefined) {
    const flame = gas.combustion
    if (!flame || !simulationRange(flame.fuelPerSecond, 0, 20) || !simulationRange(flame.ignitionK, 1, 5000)
      || !simulationRange(flame.burnRate, 0, 60) || !simulationRange(flame.heatReleaseK, 0, 10000)
      || !simulationRange(flame.smokeYield, 0, 1)) throw new RangeError('Flame fuel, ignition, reaction or soot yield is out of range.')
  }
}

/** Inspect a typed Smoke layer without constructing any solver or media. */
export function isGasOutput(layer: Layer | undefined): layer is Layer & { readonly simulationOutput: 'gas' } {
  return !!layer && layer.type === 'particleEmitter' && layer.simulationOutput === 'gas' && !layer.particleEmitter
}

/** Validate the display slab coefficients independent of time and source. */
export function assertGasLook(look: GasLook): void {
  if (!look || look.schemaVersion !== 1 || !simulationRange(look.extinctionM2Kg, 0, 50)
    || !simulationRange(look.depthM, .001, 100)) throw new RangeError('Invalid Smoke optical extinction or depth.')
  if (look.flame !== undefined && (!look.flame || typeof look.flame.color !== 'string'
    || !parseAnimatableColor(look.flame.color) || !simulationRange(look.flame.gain, 0, 20))) {
    throw new RangeError('Invalid Flame color or emission gain.')
  }
}

/** Portable import checks identity and appearance before loading field bytes. */
export function assertSceneGasBindings(scene: Pick<ChronoScene, 'layers' | 'assets'>): void {
  const types = new Map(scene.assets?.map(asset => [asset.id, asset.type]))
  for (const layer of scene.layers) {
    if (layer.gasLook !== undefined) {
      if (!isGasOutput(layer)) throw new Error('Smoke appearance belongs to a Gas output.')
      assertGasLook(layer.gasLook)
    }
    const binding = layer.gasPlayback
    if (binding !== undefined && (!isGasOutput(layer) || !isSimulationLayerPlayback(binding, types, 'gasPlayback')
      || binding.solverVersion !== undefined && binding.solverVersion !== 1 && binding.solverVersion !== 2)) {
      throw new Error('Invalid Smoke playback reference.')
    }
  }
}
