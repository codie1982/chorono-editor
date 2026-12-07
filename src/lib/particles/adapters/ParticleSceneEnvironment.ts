import type { ChronoScene, Layer } from '@/lib/types'
import { evaluateSceneFrame } from '@/lib/runtime/evaluateSceneFrame'
import { materializeRenderScene } from '@/lib/render/materializeOverrides'
import { createLayerWorldMatrixResolver } from '@/lib/geometry/resolveLayerWorldMatrix'
import type { Matrix2D } from '@/lib/geometry/Matrix2D'
import { resolveInstanceLayer } from '@/lib/clone/InstanceResolver'
import { resolveMesh2DDeformation } from '@/lib/mesh2d/deformation/resolveMesh2DDeformation'
import { meshDeformationAssetService } from '@/lib/asset/meshDeformation'
import type { MeshDeformationLease } from '@/lib/asset/meshDeformation'
import type { ResourceAllocator, ResourceReservation } from '@/lib/resources/budget/types'
import type { ParticleVector } from '../inspection'
import { spatialAdd as add, spatialSubtract as sub, spatialScale as scale } from '@/lib/geometry/math/spatialVector'
import type { ParticleSimulationSource } from '../simulation/ParticleSimulationSource'
import type { ParticleEmissionPlacement, ParticleSimulationEnvironment } from '../simulation/ParticleRuntimeTypes'
import type { ParticleColliderGeometry, ParticleColliderMotion } from '../collision/ParticleCollider'
import { sceneSourceData } from '@/lib/format/scene/sceneSourceData'
import { ParticleLayerGeometry } from './ParticleLayerGeometry'
import { particleModelProxy } from './ParticleModelProxyAdapter'
import { particleSceneDependencyHash, particleSceneReadSet } from './ParticleSceneDependencies'
import { particleColliderLayerId, resolveParticleSceneHelpers } from './ParticleSceneHelpers'
import { environmentAccelerationContains2D, type SceneEnvironment2D } from '@/lib/simulation/SceneEnvironment2D'
import { bindParticleOutline } from './ParticleOutlineBinding'
import { ParticleSplineOutline } from './ParticleSplineOutline'
import { particleEmissionInputs, particleGeometrySourceIds, ParticleRecordedSources } from './ParticleRecordedSources'
import { particleWireInputs } from './ParticleWireInputs'
import { particleParameterTimelineHash, particleParameterTimelines, prepareParticleParameterSampler } from './ParticleParameterSampling'

interface PreparedFrame { timeMs: number; scene: ChronoScene; matrix(layer: Layer): Matrix2D }

/**
 * Owns the scene/physics conversion boundary for a borrowed immutable document.
 * 2D uses the existing evaluated hierarchy/anchor matrix, once converting px
 * to metres. World3d uses an explicit identity world/emitter basis independent
 * of 2D box placement. Model-root proxies remain real world primitives.
 * Two prepared scene frames are retained; geometry and deformation leases
 * have explicit ownership. dispose cancels no unrelated jobs or font cache.
 * Inspection owns a separate one-target environment that only samples exact
 * ticks. Query-only layers infer material/outline and have no solver motion.
 */
export class ParticleSceneEnvironment implements ParticleSimulationEnvironment {
  readonly dependencyHash: string
  readonly originTimeMs: number
  readonly sampleParameters: ParticleSimulationEnvironment['sampleParameters']
  private readonly geometry: ParticleLayerGeometry
  private readonly splineOutline: ParticleSplineOutline
  private readonly readSet: readonly Layer[]
  private readonly frames = new Map<number, PreparedFrame>()
  private readonly clips = new Map<string, MeshDeformationLease>()
  private readonly reservation: ResourceReservation
  private disposed = false
  private readonly scene: ChronoScene
  private readonly helpers: SceneEnvironment2D
  private readonly pointSources: ReadonlyMap<string, ParticleVector>
  private readonly recordings: ParticleRecordedSources
  private readonly staticHelperMotions = new Map<string, ParticleColliderMotion>()
  private readonly helperFields = new Map<string, (position: ParticleVector) => ParticleVector>()

  constructor(scene: ChronoScene, private readonly emitterId: string, private readonly source: ParticleSimulationSource, budget: ResourceAllocator,
    readonly emitterPlacement?: ParticleEmissionPlacement, private readonly inspection?: 'layer' | 'collider') {
    this.originTimeMs = scene.layers.find(layer => layer.id === emitterId)?.startMs ?? 0
    this.helpers = resolveParticleSceneHelpers(scene, source)
    const emission = particleEmissionInputs(scene, source, emitterId)
    this.pointSources = emission.points
    this.recordings = new ParticleRecordedSources(emission.recordings, this.originTimeMs)
    this.splineOutline = new ParticleSplineOutline(budget)
    this.readSet = particleSceneReadSet(scene, source, emitterId, false, this.helpers)
    const parameterTimelines = particleParameterTimelines(scene, source, emitterId)
    this.sampleParameters = prepareParticleParameterSampler(parameterTimelines, source, this.originTimeMs, particleWireInputs(scene, source, emitterId))
    this.dependencyHash = particleSceneDependencyHash(scene, source, emitterId, emitterPlacement?.signature, inspection ? 'instantaneous' : 'sweep',
      particleParameterTimelineHash(parameterTimelines) ?? null)
    const ids = new Set(this.readSet.map(layer => layer.id))
    const portable = sceneSourceData(scene)
    this.scene = { ...portable, layers: [...this.readSet], assets: portable.assets.filter(asset => asset.type === 'font' || this.readSet.some(layer => layer.mesh2d?.deformation?.assetId === asset.id)),
      timelines: portable.timelines.map(timeline => ({ ...timeline, tracks: timeline.tracks.filter(track => ids.has(track.target.match(/^layers\.([^.]+)\./)?.[1] ?? '')) })),
      bindings: [], parameterWires: [], stateMachines: [], triggers: [], initialState: {} }
    const ticket = budget.reserve('preview', Math.max(65536, scene.layers.length * 2048))
    if (!ticket) throw new Error('Particle scene snapshot admission refused')
    this.reservation = ticket; ticket.commit()
    let geometry: ParticleLayerGeometry | undefined
    try {
      this.geometry = geometry = new ParticleLayerGeometry(budget)
      for (const binding of source.colliders) {
        const helper = binding.enabled && binding.sourceKind === 'helper' && this.helpers.colliders.find(item => item.id === binding.objectId)
        if (!helper || helper.source !== 'rectangle') continue
        const { min, max } = helper.boundsMeters
        const geometry = { kind: 'contours2d' as const, solid: binding.profile === 'solid2d', contours: [{ closed: true,
          points: [min, { x: max.x, y: min.y }, max, { x: min.x, y: max.y }] }] }
        this.staticHelperMotions.set(binding.id, { id: binding.id, objectId: helper.id, start: geometry, end: geometry, thicknessMeters: binding.thicknessMeters })
      }
      for (const field of this.helpers.accelerations) {
        const value = [field.acceleration.x, field.acceleration.y] as const, zero = [0, 0] as const
        this.helperFields.set(field.id, position => environmentAccelerationContains2D(field, position[0], position[1]) ? value : zero)
      }
    } catch (error) { geometry?.dispose(); ticket.release(); throw error }
  }

  /** Prepare bound text/deformation through existing media owners; cancellation never publishes partial source. */
  async prepare(signal?: AbortSignal): Promise<void> {
    try {
      if (this.emitterPlacement?.error) throw new Error(this.emitterPlacement.error)
      const geometryIds = new Set([...this.source.colliders.filter(binding => binding.enabled).flatMap(binding => {
        const id = particleColliderLayerId(binding, this.helpers)
        return id ? [id] : []
      }),
        ...particleGeometrySourceIds(this.source)])
      const geometryLayers = this.readSet.filter(layer => geometryIds.has(layer.id)).map(layer => resolveInstanceLayer(layer, this.scene.layers) ?? layer)
      await this.geometry.prepareText(this.scene, geometryLayers, signal)
      await this.recordings.prepare(signal)
      for (const layer of geometryLayers) {
        const id = layer.mesh2d?.deformation?.assetId
        if (!id || this.clips.has(id)) continue
        const asset = this.scene.assets.find(asset => asset.id === id)
        if (!asset) throw new Error(`Particle collider deformation asset missing: ${id}`)
        const lease = await meshDeformationAssetService.acquire(asset, { signal })
        if (this.disposed || signal?.aborted) { lease.release(); throw new Error('Particle scene preparation cancelled') }
        const binding = layer.mesh2d!.deformation!
        const origin = this.scene.layers.find(item => item.id === this.emitterId)?.startMs ?? 0
        const colliderInput = !this.inspection && particleSceneReadSet(this.scene, this.source, this.emitterId, true, this.helpers).some(item => item.id === layer.id)
        if (colliderInput && (binding.loop || Array.from(lease.value.sampleTimes()).some(time => {
          const tick = (binding.startTimeMs + time / binding.playbackRate - origin) / 1000 * this.source.settings.stepHz
          return Math.abs(tick - Math.round(tick)) > 1e-8
        }))) { lease.release(); throw new Error('Particle deformed collider requires non-looping clip samples aligned to physics ticks') }
        this.clips.set(id, lease)
      }
    } catch (error) { this.dispose(); throw error }
  }

  /** Source-local SI → world SI; a point includes emitter translation, a vector does not. */
  toWorld(v: ParticleVector, time: number, point: boolean): ParticleVector {
    if (v.length === 3) return scale(v, 1)
    const frame = this.frame(time), emitter = this.layer(frame, this.emitterId), matrix = frame.matrix(emitter), units = this.source.settings.metersPerPixel
    const value = point ? matrix.applyToPoint({ x: v[0] / units, y: v[1] / units }) : matrix.applyToVector({ x: v[0], y: v[1] })
    return point ? [value.x * units, value.y * units] : [value.x, value.y]
  }

  /** World SI → emitter-local SI through the exact inverse affine basis. Singular transforms fail. */
  toLocal(v: ParticleVector, time: number, point: boolean): ParticleVector {
    if (v.length === 3) return scale(v, 1)
    const frame = this.frame(time), matrix = frame.matrix(this.layer(frame, this.emitterId)).invert(), units = this.source.settings.metersPerPixel
    const value = point ? matrix.applyToPoint({ x: v[0] / units, y: v[1] / units }) : matrix.applyToVector({ x: v[0], y: v[1] })
    return point ? [value.x * units, value.y * units] : [value.x, value.y]
  }

  /** Physical velocity expressed in the emitter's linear basis, without a moving-frame derivative approximation. */
  localVelocity(_position: ParticleVector, velocity: ParticleVector, time: number): ParticleVector {
    return this.toLocal(velocity, time, false)
  }

  /** Inverse basis conversion for an explicitly local velocity vector. */
  worldVelocity(_position: ParticleVector, velocity: ParticleVector, time: number): ParticleVector {
    return this.toWorld(velocity, time, false)
  }

  /** Area samples use validated triangles; outline samples use actual world edge lengths, including holes. */
  sampleLayer(id: string, boundary: 'outline' | 'fill', u: number, v: number, time: number): ParticleVector {
    if (this.source.asset.topology.spatialMode !== 'plane2d') throw new Error('General 3D mesh emission is a Phase 2 capability')
    const frame = this.frame(time), layer = this.layer(frame, id), matrix = frame.matrix(layer), units = this.source.settings.metersPerPixel
    const local = boundary === 'fill' ? this.geometry.sampleFill(layer, u, v) : bindParticleOutline(this.geometry.get(layer), matrix, u).local
    const world = matrix.applyToPoint(local)
    return [world.x * units, world.y * units]
  }

  /** Capture a material coordinate and evaluate it through the same timeline,
   * deformation and parent affine in exact source-relative seconds. */
  bindLayerSurface(id: string, boundary: 'outline' | 'fill', u: number, v: number, seconds: number) {
    if (this.source.asset.topology.spatialMode !== 'plane2d') throw new Error('Follow Surface requires a 2D source')
    const first = this.frame(seconds), layer = this.layer(first, id), matrix = first.matrix(layer)
    const evaluate = boundary === 'fill' ? this.geometry.bindFill(layer, u, v)
      : layer.type === 'spline' ? this.splineOutline.bind(layer, matrix, u) : this.bindFlattenedOutline(layer, matrix, u)
    const at = (time: number): ParticleVector => {
      const frame = this.frame(time), next = this.layer(frame, id)
      const local = evaluate(next)
      const world = frame.matrix(next).applyToPoint(local), units = this.source.settings.metersPerPixel
      return [world.x * units, world.y * units]
    }
    return { position: at(seconds), at }
  }

  /** Legacy paths and mesh outlines use their existing polyline material coordinate. */
  private bindFlattenedOutline(layer: Layer, matrix: Matrix2D, u: number) {
    const outline = bindParticleOutline(this.geometry.get(layer), matrix, u)
    return (next: Layer) => outline.evaluate(this.geometry.get(next))
  }

  /** Editor point guides are authored in composition px and are never rendered. */
  samplePointHelper(id: string): ParticleVector {
    const point = this.pointSources.get(id)
    if (!point) throw new Error(`Particle Point Helper is unbound: ${id}`)
    return point
  }

  /** Exact source event from an applied readable recording. */
  recordedEvent(nodeId: string) { return this.recordings.event(nodeId) }

  /** Recorded input position in the current composition scale, with no source solver. */
  recordedPosition(nodeId: string, timeSeconds: number) { return this.recordings.position(nodeId, timeSeconds) }

  /** Prepared world-space collider motion, independent of render visibility. */
  colliders(start: number, end: number): readonly ParticleColliderMotion[] {
    return this.source.colliders.filter(binding => binding.enabled).map(binding => {
      const staticHelper = this.staticHelperMotions.get(binding.id)
      if (staticHelper) return staticHelper
      const helper = binding.sourceKind === 'helper' ? this.helpers.colliders.find(source => source.id === binding.objectId) : undefined
      const objectId = helper?.source === 'layer' ? helper.layerId : binding.objectId
      const geometry = (time: number): ParticleColliderGeometry => {
        const frame = this.frame(time), layer = this.layer(frame, objectId)
        if (binding.profile.endsWith('3d')) return particleModelProxy(layer, binding)
        const local = this.geometry.get(layer), inferred = this.inspection === 'layer'
        const solid = inferred ? local.solidContours.length > 0 : binding.profile === 'solid2d'
        if (!inferred && solid && local.contours.some(ring => !ring.closed)) throw new Error(`Collider ${binding.id}: open lines require an outline profile/thickness`)
        const rings = inferred ? [...local.solidContours, ...local.contours.filter(ring => !ring.closed)] : solid ? local.solidContours : local.contours
        const matrix = frame.matrix(layer), units = this.source.settings.metersPerPixel
        return { kind: 'contours2d', solid, contours: rings.map(ring => ({ closed: ring.closed,
          points: ring.points.map(p => { const world = matrix.applyToPoint(p); return { x: world.x * units, y: world.y * units } }) })) }
      }
      const a = geometry(start), b = start === end ? a : geometry(end)
      if (a.kind === 'contours2d' && b.kind === 'contours2d' && end > start) {
        const middle = geometry((start + end) / 2)
        if (middle.kind !== 'contours2d' || a.contours.length !== b.contours.length || a.contours.some((ring, i) => ring.points.length !== b.contours[i].points.length
          || ring.points.some((p, j) => Math.hypot(middle.contours[i].points[j].x - (p.x + b.contours[i].points[j].x) / 2,
            middle.contours[i].points[j].y - (p.y + b.contours[i].points[j].y) / 2) > 1e-4))) throw new Error(`Collider ${binding.id}: curved/topology motion exceeds 0.1 mm interval profile; increase fixed-step Hz or bake compatible motion`)
      }
      return { id: binding.id, objectId, start: a, end: b, thicknessMeters: binding.thicknessMeters }
    })
  }

  /** Borrow immutable two-dimensional acceleration tuples while each CPU
   * particle samples the same optional world-space radius. */
  accelerationHelper(id: string): (position: ParticleVector) => ParticleVector {
    const field = this.helperFields.get(id)
    if (!field) throw new Error(`Particle acceleration helper is unavailable: ${id}.`)
    return field
  }

  /** Release borrowed clips, prepared geometry and scene-frame copies before budget release. */
  dispose(): void {
    this.disposed = true; this.frames.clear(); this.clips.forEach(lease => lease.release()); this.clips.clear(); this.staticHelperMotions.clear()
    this.helperFields.clear(); this.recordings.dispose(); this.splineOutline.dispose(); this.geometry.dispose(); this.reservation.release()
  }

  /** Evaluate the existing scene driver/modifier/hierarchy pipeline at source-relative seconds. */
  private frame(time: number): PreparedFrame {
    if (this.disposed) throw new Error('Particle scene environment is disposed')
    const cached = this.frames.get(time)
    if (cached) return cached
    const origin = this.scene.layers.find(layer => layer.id === this.emitterId)?.startMs ?? 0, timeMs = origin + time * 1000
    const overrides = evaluateSceneFrame(this.scene, timeMs).overrides, scene = materializeRenderScene(this.scene, overrides)
    const frame = { scene, timeMs, matrix: createLayerWorldMatrixResolver(scene, timeMs, overrides) }
    this.frames.set(time, frame)
    if (this.frames.size > 2) this.frames.delete(this.frames.keys().next().value!)
    return frame
  }

  /** Resolve one evaluated source, requiring valid applied deformation rather than silently using rest geometry. */
  private layer(frame: PreparedFrame, id: string): Layer {
    if (!this.readSet.some(layer => layer.id === id)) throw new Error(`Particle input is unbound: ${id}`)
    const layer = frame.scene.layers.find(layer => layer.id === id)
    if (!layer) throw new Error(`Particle input object disappeared: ${id}`)
    const binding = layer.mesh2d?.deformation
    if (!binding) return layer
    const resolution = resolveMesh2DDeformation(layer, this.clips.get(binding.assetId)?.value,
      frame.timeMs)
    if (resolution.status !== 'playing' || !resolution.positions) throw new Error(`Particle Mesh2D ${id}: ${resolution.status}`)
    return { ...layer, mesh2d: { ...layer.mesh2d!, geometry: { ...layer.mesh2d!.geometry, positions: Array.from(resolution.positions) } } }
  }
}
