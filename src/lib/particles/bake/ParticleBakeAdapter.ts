import type { ResourceLease } from '@/lib/resources/residency'
import type { ChronoScene, Layer } from '@/lib/types'
import type { BakeAdapter, BakePreparationContext } from '@/lib/bake/BakeContracts'
import { editorResourceBudget, type ResourceAllocator, type ResourceReservation } from '@/lib/resources/budget'
import { ParticleProgramCompiler } from '../simulation/ParticleProgramCompiler'
import { ParticleSimulationRuntime } from '../simulation/ParticleSimulationRuntime'
import type { ParticleEmissionPlacement } from '../simulation/ParticleRuntimeTypes'
import { ParticleSceneEnvironment } from '../adapters/ParticleSceneEnvironment'
import { particleSceneDependencyHash } from '../adapters/ParticleSceneDependencies'
import { particleParameterTimelineHash, particleParameterTimelines } from '../adapters/ParticleParameterSampling'
import { ParticlePlaybackClip } from '../playback/ParticlePlaybackClip'
import { ParticlePlaybackCodec } from '../playback/ParticlePlaybackCodec'
import type { ParticleMeasurementFrame } from '../inspection'

export interface ParticleBakeRecipe {
  readonly version: 1; readonly layerId: string; readonly sourceHash: string; readonly dependencyHash: string
  readonly parameterTimelineHash?: string
  readonly previousGenerationId: string | null; readonly generation: number; readonly firstTick: number; readonly lastTick: number
  readonly maxBytes: number
}

/** Compile immutable provenance and an inclusive exact-tick range. A native emitter placement contributes the same dependency signature as live preview, without entering the serializable recipe. Warmup always starts at tick zero. */
export function createParticleBakeRecipe(scene: ChronoScene, layer: Layer, firstTick = 0, lastTick?: number, maxBytes = 16 * 1024 ** 2,
  emission?: ParticleEmissionPlacement): ParticleBakeRecipe {
  if (layer.instanceOf) throw new Error('Make an independent particle copy before baking this live instance')
  if (!layer.particleEmitter?.simulation) throw new Error('Select a particle simulation')
  if (emission?.error) throw new Error(emission.error)
  const program = new ParticleProgramCompiler().compile(layer.particleEmitter.simulation)
  const end = lastTick ?? program.source.settings.stepHz * program.source.settings.durationSeconds
  if (![firstTick, end, maxBytes].every(Number.isSafeInteger) || firstTick < 0 || end < firstTick
    || end > program.source.settings.stepHz * program.source.settings.durationSeconds || maxBytes < 1024 || maxBytes > 32 * 1024 ** 2) throw new Error('Invalid particle bake range/budget')
  const parameterHash = particleParameterTimelineHash(particleParameterTimelines(scene, program.source, layer.id))
  return { version: 1, layerId: layer.id, sourceHash: program.sourceHash,
    dependencyHash: particleSceneDependencyHash(scene, program.source, layer.id, emission?.signature, 'sweep', parameterHash ?? null),
    ...(parameterHash ? { parameterTimelineHash: parameterHash } : {}),
    previousGenerationId: layer.particleEmitter.playback?.generationId ?? null, generation: program.source.instance.generation,
    firstTick, lastTick: end, maxBytes }
}

/** Current source and applied-generation check; two prepared candidates cannot overwrite a later accepted generation. */
export function isParticleBakeCurrent(scene: ChronoScene, recipe: ParticleBakeRecipe, emission?: ParticleEmissionPlacement): boolean {
  try {
    const layer = scene.layers.find(layer => layer.id === recipe.layerId)
    if (!layer) return false
    const current = createParticleBakeRecipe(scene, layer, recipe.firstTick, recipe.lastTick, recipe.maxBytes, emission)
    return current.sourceHash === recipe.sourceHash && current.dependencyHash === recipe.dependencyHash
      && current.parameterTimelineHash === recipe.parameterTimelineHash && current.previousGenerationId === recipe.previousGenerationId
  } catch { return false }
}

/** Owns one complete candidate and its peak/retained charge. BakeService releases on discard/stale/commit; no scene mutation precedes explicit Apply. */
export class ParticleBakePreview {
  private pins = 1
  private ownerReleased = false
  private encoded?: ArrayBuffer
  private clipValue?: ParticlePlaybackClip
  constructor(readonly recipe: ParticleBakeRecipe, clip: ParticlePlaybackClip, encoded: ArrayBuffer, private reservation?: ResourceReservation) {
    this.clipValue = clip; this.encoded = encoded
  }
  /** Borrow while this preview lives; reads are detached immutable fixed-tick states. */
  get clip(): ParticlePlaybackClip { if (this.ownerReleased || !this.clipValue) throw new Error('Particle preview released'); return this.clipValue }
  /** Transfer/copy encoded bytes synchronously into a managed asset source. */
  withEncodedBytes<T>(consume: (buffer: ArrayBuffer) => T): T { if (this.ownerReleased || !this.encoded) throw new Error('Particle preview released'); return consume(this.encoded) }
  /** Independent candidate-view pin covers asynchronous media preparation/encoding even if the job is discarded or becomes stale meanwhile. */
  retainClip(): ResourceLease<ParticlePlaybackClip> {
    if (this.ownerReleased) throw new Error('Particle preview released')
    return this.pinClip()
  }
  /** Retired values remain readable by an existing independent consumer; new job borrows are refused after release. */
  private pinClip(): ResourceLease<ParticlePlaybackClip> {
    if (!this.clipValue) throw new Error('Particle preview released')
    this.pins++; let released = false
    const owner = this
    return { get value() { if (released || !owner.clipValue) throw new Error('Particle preview pin released'); return owner.clipValue },
      retain: () => { if (released) throw new Error('Particle preview pin released'); return owner.pinClip() },
      release: () => { if (!released) { released = true; owner.unpin() } } }
  }
  /** Drop dense references before uncharging on the final independent release. */
  private unpin(): void { if (--this.pins === 0) { this.encoded = undefined; this.clipValue = undefined; this.reservation?.release(); this.reservation = undefined } }
  /** Idempotent job-owner release; pending views retain their independent charge until actual settlement. */
  release(): void { if (!this.ownerReleased) { this.ownerReleased = true; this.unpin() } }
}

/** Existing BakeAdapter boundary, independent CPU source owner. Cancellation/yield occurs at fixed-tick boundaries; unsupported/capacity failures publish no partial clip. */
export class ParticleBakeAdapter implements BakeAdapter<ParticleBakeRecipe, ParticleBakePreview> {
  readonly kind = 'particlePlayback'
  constructor(private readonly scene: ChronoScene, private readonly budget: ResourceAllocator = editorResourceBudget,
    private readonly emission?: ParticleEmissionPlacement) {}
  async prepare(recipe: ParticleBakeRecipe, context: BakePreparationContext): Promise<ParticleBakePreview> {
    if (!isParticleBakeCurrent(this.scene, recipe, this.emission)) throw new Error('Particle bake source is stale')
    const layer = this.scene.layers.find(layer => layer.id === recipe.layerId)!, program = new ParticleProgramCompiler().compile(layer.particleEmitter!.simulation!)
    const environment = new ParticleSceneEnvironment(this.scene, layer.id, program.source, this.budget, this.emission)
    const reservation = this.budget.reserve('preview', recipe.maxBytes * 24 + 65536)
    if (!reservation) { environment.dispose(); throw new Error('Particle bake peak memory admission refused') }
    let runtime: ParticleSimulationRuntime | undefined
    const check = () => { if (context.signal.aborted) throw new Error('Particle bake cancelled') }
    try {
      check(); await environment.prepare(context.signal)
      runtime = new ParticleSimulationRuntime(program, environment, this.budget, recipe.generation, JSON.stringify([program.source.instance.id, layer.id]))
      const frames: ParticleMeasurementFrame[] = []
      let bytes = 1024
      for (let tick = 0; tick <= recipe.lastTick; tick++) {
        check()
        const frame = tick === 0 ? runtime.getFrame() : runtime.step()
        if (tick >= recipe.firstTick) {
          bytes += new TextEncoder().encode(JSON.stringify(frame)).byteLength
          if (bytes > recipe.maxBytes) throw new Error(`Particle bake exceeds ${recipe.maxBytes} encoded byte budget at tick ${tick}`)
          frames.push(frame)
        }
        if (tick % 16 === 0) {
          context.reportProgress({ value: tick / Math.max(1, recipe.lastTick) * .8, phase: 'simulate', message: `Tick ${tick}/${recipe.lastTick} · ${bytes} bytes` })
          await new Promise<void>(resolve => setTimeout(resolve, 0))
        }
      }
      check()
      const clip = new ParticlePlaybackClip({ version: 1, kind: 'particle-playback', completion: 'complete', interpolation: 'previous-tick-hold',
        identity: frames[0].identity, dependencyHash: recipe.dependencyHash, firstTick: recipe.firstTick, frames })
      frames.length = 0
      context.reportProgress({ value: .85, phase: 'encode', message: 'Encoding and verifying complete particle playback' })
      const codec = new ParticlePlaybackCodec(), encoded = await codec.encode(clip)
      check()
      // Independently decode the actual outgoing bytes, so a complete preview is also reopenable.
      const verified = await codec.decode(encoded)
      if (verified.firstTick !== recipe.firstTick || verified.lastTick !== recipe.lastTick) throw new Error('Particle playback verification range mismatch')
      check()
      if (!reservation.resize(clip.byteLength + encoded.byteLength)) throw new Error('Particle retained preview admission refused')
      reservation.commit()
      context.reportProgress({ value: 1, phase: 'preview', message: `${recipe.lastTick - recipe.firstTick + 1} complete ticks ready` })
      return new ParticleBakePreview(recipe, clip, encoded, reservation)
    } catch (error) { reservation.release(); throw error }
    finally { runtime?.dispose(); environment.dispose() }
  }
}
