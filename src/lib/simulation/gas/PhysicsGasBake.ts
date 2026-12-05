import type { BakePreparationContext, BakeSourceIdentity } from '@/lib/bake/BakeContracts'
import { canonicalJson, hashCanonicalRecords } from '@/lib/hash/CanonicalRecordHash'
import { editorResourceBudget, type ResourceReservation } from '@/lib/resources/budget'
import { cancelledJobError, OneShotWorkerClient } from '@/lib/resources/jobs'
import { LayerIndex } from '@/lib/scene/LayerIndex'
import type { Asset, ChronoScene } from '@/lib/types'
import type { PhysicsGasAuthoring, PhysicsRegionPx, PhysicsWorldSettings } from '@/lib/types/physics'
import { capturePlanarDeformationWorld } from '../deformation/PlanarDeformationSource'
import { createSimulationPlaybackAsset } from '../SimulationPlaybackAsset'
import { MAX_GAS_BYTES, MAX_GAS_GRID_CELLS, MAX_GAS_TICKS } from './GasLimits'
import { GasPlaybackClip } from './GasPlaybackClip'
import { solveGasSimulation, type GasSimulationInput, type GasSimulationResult } from './GasSimulation'
import { assertPhysicsGas, isGasOutput } from './PhysicsGasAuthoring'

const worker = new OneShotWorkerClient<GasSimulationInput, GasSimulationResult>({
  label: 'Smoke', timeoutMs: 30_000, createWorker: () => new Worker(new URL('./gasSimulation.worker.ts', import.meta.url)),
})

/** Immutable Smoke bake input. The optical material, output layer placement
 * and prior accepted cache are independent of the physics fingerprint. */
export interface PhysicsGasBakeRecipe {
  readonly source: BakeSourceIdentity & { readonly revision: string }
  readonly gas: PhysicsGasAuthoring
  readonly layerId: string
  readonly world: PhysicsWorldSettings
  readonly input: GasSimulationInput
  readonly estimatedPayloadBytes: number
  readonly solverVersion: 1 | 2
}

/** Snapshot one explicit gas domain and the linked world environment.
 * Quantization uses an integer grid; actual cell dimensions are domain size
 * divided by its count so the solved domain exactly matches authored bounds. */
export function compilePhysicsGasBake(scene: ChronoScene, id: string): PhysicsGasBakeRecipe {
  const physics = scene.physics?.world
  const gas = physics?.gases?.find(item => item.id === id)
  if (!physics || !gas) throw new Error('Choose a Smoke source in this Physics Scene.')
  assertPhysicsGas(gas)
  const index = new LayerIndex(scene.layers)
  if (!isGasOutput(index.get(gas.layerId))) throw new Error('The Smoke output layer is missing.')
  const { world, clock, colliders, accelerations } = capturePlanarDeformationWorld(scene, physics, index)
  const { pixelsPerMeter: ppm, durationMs, stepHz, sampleFps, gravityX, gravityY } = world
  const columns = Math.ceil(gas.domainPx.width / gas.cellSizePx), rows = Math.ceil(gas.domainPx.height / gas.cellSizePx)
  const solverVersion = gas.combustion ? 2 : 1
  const estimatedPayloadBytes = 65536 + clock.sampleCount * (8 + columns * rows * 8 * solverVersion)
  if (clock.totalTicks > MAX_GAS_TICKS || columns * rows > MAX_GAS_GRID_CELLS || estimatedPayloadBytes > MAX_GAS_BYTES) {
    throw new RangeError('Smoke grid or sample range exceeds the bake budget. Increase cell size or reduce range.')
  }
  const metres = ({ x, y, width, height }: PhysicsRegionPx) => ({ x: x / ppm, y: y / ppm, width: width / ppm, height: height / ppm })
  const input: GasSimulationInput = { stepHz, durationMs, sampleFps, columns, rows, domain: metres(gas.domainPx),
    emitter: { ...metres(gas.emitterPx), smokePerSecond: gas.smokePerSecond, heatPerSecond: gas.heatPerSecond,
      velocityX: gas.emitterVelocityX / ppm, velocityY: gas.emitterVelocityY / ppm },
    ambientK: gas.ambientK, thermalLift: gas.thermalLift, smokeWeight: gas.smokeWeight,
    smokeDecay: gas.smokeDecay, cooling: gas.cooling, openTop: gas.openTop,
    gravity: { x: gravityX, y: gravityY }, fields: accelerations, colliders,
    ...(gas.combustion ? { combustion: { ...gas.combustion } } : {}),
  }
  const revision = hashCanonicalRecords('mac-smoke-2d-v' + solverVersion,
    [physics.id, gas.layerId, canonicalJson(world), canonicalJson(input)])
  return { source: { kind: 'physics-gas', ownerId: id, revision }, layerId: gas.layerId, gas: structuredClone(gas),
    world: { ...world }, input, estimatedPayloadBytes, solverVersion }
}

/** Compare current editable recipe and environment with the accepted job. */
export function isPhysicsGasBakeCurrent(scene: ChronoScene, recipe: PhysicsGasBakeRecipe): boolean {
  try { return compilePhysicsGasBake(scene, recipe.gas.id).source.revision === recipe.source.revision }
  catch { return false }
}

/** A complete preview retains owned packed and encoded fields within one
 * preview-budget allocation. The BakeService controls release and commit. */
export class PhysicsGasBakePreview {
  readonly report
  private payload?: { clip: GasPlaybackClip; encoded: ArrayBuffer; memory: ResourceReservation }

  constructor(clip: GasPlaybackClip, encoded: ArrayBuffer, memory: ResourceReservation) {
    this.payload = { clip, encoded, memory }
    this.report = { sampleCount: clip.sampleCount, durationMs: clip.header.durationMs,
      encodedBytes: encoded.byteLength, diagnostics: clip.diagnostics }
  }

  /** Borrow the complete solver field samples while the preview is alive. */
  get clip(): GasPlaybackClip {
    if (!this.payload) throw new Error('Smoke preview was released.')
    return this.payload.clip
  }

  /** Create a typed Blob while the encoded preview is still pinned. */
  withEncodedBytes<T>(consume: (bytes: ArrayBuffer) => T): T {
    if (!this.payload) throw new Error('Smoke preview was released.')
    return consume(this.payload.encoded)
  }

  /** Idempotently release preview and its retained reservation. */
  release(): void {
    this.payload?.memory.release()
    this.payload = undefined
  }
}

/** Run the bounded MAC solver through the existing task and one-shot Worker.
 * Admission precedes allocation; invalid, stale or cancelled work publishes no fields. */
export async function preparePhysicsGasBake(recipe: PhysicsGasBakeRecipe,
  context: BakePreparationContext): Promise<PhysicsGasBakePreview> {
  if (context.signal.aborted) throw cancelledJobError()
  const memory = editorResourceBudget.reserve('preview', recipe.estimatedPayloadBytes * 3 + 2 * 1024 ** 2)
  if (!memory) throw new RangeError('Smoke preview exceeds the shared memory budget.')
  memory.commit()
  let retained = false
  try {
    context.reportProgress({ phase: 'simulate', value: .15, message: 'Solving smoke velocity and pressure.' })
    const result = typeof Worker === 'function' ? await worker.execute(recipe.input, context.signal)
      : solveGasSimulation(recipe.input, context.signal)
    if (context.signal.aborted) throw cancelledJobError()
    const clip = new GasPlaybackClip({ solverVersion: recipe.solverVersion, recipeHash: recipe.source.revision,
      generationId: recipe.source.revision, stepHz: recipe.world.stepHz, durationMs: recipe.world.durationMs,
      pixelsPerMeter: recipe.world.pixelsPerMeter, columns: recipe.input.columns, rows: recipe.input.rows }, result)
    const encoded = clip.encode()
    if (!memory.resize(clip.byteLength + encoded.byteLength)) throw new RangeError('Smoke playback exceeds the shared memory budget.')
    context.reportProgress({ phase: 'encode', value: 1, message: 'Smoke playback ready.' })
    retained = true
    return new PhysicsGasBakePreview(clip, encoded, memory)
  } finally { if (!retained) memory.release() }
}

/** Publish a portable encoded preview through the ordinary source pool. */
export function createPhysicsGasBakeAsset(preview: PhysicsGasBakePreview,
  input: { readonly assetId: string; readonly name: string }): { asset: Asset; release(): void } {
  return createSimulationPlaybackAsset(preview, input, {
    extension: '.chgas', mime: 'application/x-chorono-gas-playback', type: 'gasPlayback',
    tag: preview.clip.header.solverVersion === 2 ? 'flame' : 'smoke',
    notes: 'MAC 2D · ' + preview.clip.header.recipeHash + ' · ' + preview.report.sampleCount + ' samples',
  })
}
