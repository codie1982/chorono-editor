import type { BakePreparationContext, BakeSourceIdentity } from '@/lib/bake/BakeContracts'
import { canonicalJson, hashCanonicalRecords } from '@/lib/hash/CanonicalRecordHash'
import { editorResourceBudget, type ResourceReservation } from '@/lib/resources/budget'
import { cancelledJobError, OneShotWorkerClient } from '@/lib/resources/jobs'
import { LayerIndex } from '@/lib/scene/LayerIndex'
import type { Asset, ChronoScene } from '@/lib/types'
import type { PhysicsFluidAuthoring, PhysicsRegionPx, PhysicsWorldSettings } from '@/lib/types/physics'
import { capturePlanarDeformationWorld } from '../deformation/PlanarDeformationSource'
import { createSimulationPlaybackAsset } from '../SimulationPlaybackAsset'
import { FluidPlaybackClip } from './FluidPlaybackClip'
import { MAX_FLUID_BYTES, MAX_FLUID_PARTICLES, MAX_FLUID_TICKS } from './FluidLimits'
import { solveFluidSimulation, type FluidSimulationInput, type FluidSimulationResult } from './FluidSimulation'
import { assertPhysicsFluid, isLiquidOutput } from './PhysicsFluidAuthoring'

const FLUID_SOLVER_VERSION = 1
const FLUID_MIME = 'application/x-chorono-fluid-playback'
const worker = new OneShotWorkerClient<FluidSimulationInput, FluidSimulationResult>({
  label: 'Liquid', timeoutMs: 25_000,
  createWorker: () => new Worker(new URL('./fluidSimulation.worker.ts', import.meta.url)),
})

/** Detached job input. Display style and prior cache is excluded from source
 * identity so Metaball and particle appearance can change independently. */
export interface PhysicsFluidBakeRecipe {
  readonly source: BakeSourceIdentity & { readonly revision: string }
  readonly layerId: string
  readonly fluid: PhysicsFluidAuthoring
  readonly world: PhysicsWorldSettings
  readonly input: FluidSimulationInput
  readonly estimatedPayloadBytes: number
}

/** Convert one explicit Liquid source to a fixed-step SI recipe. Solid and
 * acceleration helpers are borrowed from the existing Physics Scene capture. */
export function compilePhysicsFluidBake(scene: ChronoScene, id: string): PhysicsFluidBakeRecipe {
  const physics = scene.physics?.world
  const fluid = physics?.fluids?.find(item => item.id === id)
  if (!physics || !fluid) throw new Error('Choose a Liquid source in this Physics Scene.')
  assertPhysicsFluid(fluid)
  const index = new LayerIndex(scene.layers)
  if (!isLiquidOutput(index.get(fluid.layerId))) throw new Error('The Liquid output layer is missing.')
  const { world, clock, colliders, accelerations } = capturePlanarDeformationWorld(scene, physics, index)
  const { pixelsPerMeter: ppm, durationMs, stepHz, sampleFps, gravityX, gravityY } = world
  const born = fluid.emitterPx.initialCount + Math.ceil(fluid.emitterPx.rate * durationMs / 1000)
  const maxParticles = Math.min(MAX_FLUID_PARTICLES, Math.max(1, born))
  const estimatedPayloadBytes = 65536 + clock.sampleCount * (12 + maxParticles * 12) + 18 * born
  if (clock.totalTicks > MAX_FLUID_TICKS || estimatedPayloadBytes > MAX_FLUID_BYTES) {
    throw new RangeError('Liquid range exceeds the fixed-step or playback budget. Reduce range, sample rate, or emission.')
  }
  const metres = (region: PhysicsRegionPx) => ({
    x: region.x / ppm, y: region.y / ppm, width: region.width / ppm, height: region.height / ppm,
  })
  const { rate, initialCount, seed } = fluid.emitterPx
  const input: FluidSimulationInput = { stepHz, durationMs, sampleFps, bounds: metres(fluid.boundsPx),
    emitter: { ...metres(fluid.emitterPx), rate, initialCount, seed },
    ...(fluid.drainPx ? { drain: metres(fluid.drainPx) } : {}),
    spacingM: fluid.spacingPx / ppm, restDensityKgM2: fluid.restDensityKgM2, iterations: fluid.iterations,
    colliders, fields: accelerations, accelerationMps2: { x: gravityX, y: gravityY }, maxParticles,
  }
  const revision = hashCanonicalRecords('pbf-liquid-2d-v' + FLUID_SOLVER_VERSION,
    [physics.id, canonicalJson(world), fluid.layerId, canonicalJson(input)])
  return { source: { kind: 'physics-fluid', ownerId: id, revision }, layerId: fluid.layerId,
    fluid: structuredClone(fluid), world: { ...world }, input, estimatedPayloadBytes }
}

/** Source freshness is independent of accepted playback and appearance.
 * Recheck after worker and on publication. Invalid edits stale the job. */
export function isPhysicsFluidBakeCurrent(scene: ChronoScene, recipe: PhysicsFluidBakeRecipe): boolean {
  try { return compilePhysicsFluidBake(scene, recipe.fluid.id).source.revision === recipe.source.revision }
  catch { return false }
}

/** Shared job owns this immutable clip and its encoded candidate until Apply,
 * cancellation or replacement. A stale UI consumer cannot read dense bytes. */
export class PhysicsFluidBakePreview {
  readonly report
  private payload?: { clip: FluidPlaybackClip; encoded: ArrayBuffer; memory: ResourceReservation }

  constructor(clip: FluidPlaybackClip, encoded: ArrayBuffer, memory: ResourceReservation) {
    this.payload = { clip, encoded, memory }
    this.report = { sampleCount: clip.sampleCount, durationMs: clip.header.durationMs,
      encodedBytes: encoded.byteLength, maxDensityRatio: clip.maxDensityRatio }
  }

  /** Borrow the complete physical samples from a live preview. */
  get clip(): FluidPlaybackClip {
    if (!this.payload) throw new Error('Liquid preview was released.')
    return this.payload.clip
  }

  /** Supply immutable encoded bytes during a synchronous typed asset transfer. */
  withEncodedBytes<T>(consume: (bytes: ArrayBuffer) => T): T {
    if (!this.payload) throw new Error('Liquid preview was released.')
    return consume(this.payload.encoded)
  }

  /** Idempotently release dense references and committed preview memory. */
  release(): void {
    this.payload?.memory.release()
    this.payload = undefined
  }
}

/** Reserve worker and codec peak before execution, and compact the ticket to
 * retained playback bytes after validation. No source is changed here. */
export async function preparePhysicsFluidBake(recipe: PhysicsFluidBakeRecipe,
  context: BakePreparationContext): Promise<PhysicsFluidBakePreview> {
  if (context.signal.aborted) throw cancelledJobError()
  const memory = editorResourceBudget.reserve('preview', 3 * recipe.estimatedPayloadBytes + 2 * 1024 ** 2)
  if (!memory) throw new RangeError('Liquid preview exceeds the shared memory budget.')
  memory.commit()
  let retained = false
  try {
    context.reportProgress({ phase: 'simulate', value: .15, message: 'Solving Liquid constraints.' })
    const result = typeof Worker === 'function' ? await worker.execute(recipe.input, context.signal)
      : solveFluidSimulation(recipe.input, context.signal)
    if (context.signal.aborted) throw cancelledJobError()
    const clip = new FluidPlaybackClip({ solverVersion: FLUID_SOLVER_VERSION, recipeHash: recipe.source.revision,
      generationId: recipe.source.revision, stepHz: recipe.world.stepHz, durationMs: recipe.world.durationMs,
      pixelsPerMeter: recipe.world.pixelsPerMeter, spacingM: recipe.input.spacingM }, result)
    const encoded = clip.encode()
    if (!memory.resize(clip.byteLength + encoded.byteLength)) throw new RangeError('Liquid playback exceeds the shared memory budget.')
    context.reportProgress({ phase: 'encode', value: 1, message: 'Liquid playback ready.' })
    retained = true
    return new PhysicsFluidBakePreview(clip, encoded, memory)
  } finally { if (!retained) memory.release() }
}

/** Transfer one preview to the existing document asset source pool. The
 * caller dispatches synchronously and releases its creator lease on all paths. */
export function createPhysicsFluidBakeAsset(preview: PhysicsFluidBakePreview,
  input: { readonly assetId: string; readonly name: string }): { asset: Asset; release(): void } {
  return createSimulationPlaybackAsset(preview, input, { extension: '.chfluid', mime: FLUID_MIME,
    type: 'fluidPlayback', tag: 'liquid', notes: 'PBF 2D · ' + preview.clip.header.recipeHash + ' · ' + preview.report.sampleCount + ' samples' })
}
