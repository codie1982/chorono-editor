import type { ChronoScene, Layer } from '../../types'
import type { Vec2 } from '../../geometry/CoordinateSystem'
import type { BakeAdapter, BakePreparationContext } from '../../bake/BakeContracts'
import { evaluateSceneFrame } from '../../runtime/evaluateSceneFrame'
import { materializeRenderScene } from '../../render/materializeOverrides'
import { createLayerWorldMatrixResolver } from '../../geometry/resolveLayerWorldMatrix'
import { canonicalJson, hashCanonicalRecords } from '../../hash/CanonicalRecordHash'
import { ParticleProgramCompiler } from '../../particles/simulation/ParticleProgramCompiler'
import { evaluatedParticleSourceHash } from '../../particles/simulation/ParticleSourceIdentity'
import { particleSceneDependencyHash } from '../../particles/adapters/ParticleSceneDependencies'
import { particlePlaybackAssetService } from '../../particles/playback/ParticlePlaybackAssetService'
import { meshDeformationAssetService } from '../../asset/meshDeformation'
import { resolveMesh2DDeformation } from '../deformation/resolveMesh2DDeformation'
import type { MeshDeformationClip } from '../deformation/MeshDeformationClip'
import { assertLayerAncestors } from '../../scene/hierarchy/assertLayerAncestors'
import { hasSpatial25D } from '../../depth25d/SpatialFrame'
import { computeMesh2DLocalBounds } from '../../geometry/mesh2d/Mesh2DGeometryQueries'
import { assertSurfaceMaskClip, assertSurfaceMaskRecipe, surfaceMaskGeometryKey, SURFACE_MASK_STAMP_LIMIT } from './codec'
import { projectMeshSurface } from './projection'
import type { SurfaceMaskClip, SurfaceMaskRecipe, SurfaceStamp } from './types'

const MAX_SAMPLES = 250_000
const MOTION_STEP_MS = 1000 / 60
export interface SurfaceMaskBakeRequest { layerId: string; recipe: SurfaceMaskRecipe }
type Receiver = Layer & { mesh2d: NonNullable<Layer['mesh2d']> }

/** Borrow the exact editable receiver and source. Preserves the separate
 * spatial renderer's capability boundary while accepting evaluated flat skin. */
function resolveInputs(scene: ChronoScene, request: SurfaceMaskBakeRequest) {
  assertSurfaceMaskRecipe(request.recipe)
  const receiver = scene.layers.find(l => l.id === request.layerId) as Receiver | undefined
  const source = scene.layers.find(l => l.id === request.recipe.sourceId)
  if (receiver?.type !== 'mesh2d' || !receiver.mesh2d || receiver.instanceOf || receiver.mesh2d.spatial ||
      hasSpatial25D(scene) || !source || source.id === receiver.id) throw new Error('Choose a flat Mesh2D and a separate movement or particle source.')
  assertLayerAncestors(scene, receiver, { editable: true })
  if (request.recipe.endMs > scene.composition.durationMs || request.recipe.startMs === request.recipe.endMs)
    throw new Error('Bake range must have a length and fit the composition.')
  return { receiver, source }
}

/** Deterministic conservative source key for pose-dependent clips. Appearance
 * and the derived output itself do not invalidate inputs. Phase-one uses the
 * authored composition timeline evaluation and authored parameter defaults. */
export function surfaceMaskSourceKey(scene: ChronoScene, request: SurfaceMaskBakeRequest): string {
  const layers = scene.layers.map(({ surfaceMask2d: _mask, effectsChain: _effects, masks: _masks, style, mesh2d, ...layer }) =>
    ({ ...layer, cornerRadius: style?.cornerRadius, mesh2d: mesh2d && {
      geometry: mesh2d.geometry, deformation: mesh2d.deformation, skin: mesh2d.skin, spatial: mesh2d.spatial,
    } }))
  return hashCanonicalRecords('mesh-surface-mask-source-v1', [canonicalJson({
    request, layers, timelines: scene.timelines, parameters: scene.parameters, bindings: scene.bindings,
    parameterWires: scene.parameterWires, depth: scene.composition.depth25d, duration: scene.composition.durationMs,
  })])
}

/** Current triangle frame and parent world pose at one composition time.
 * Borrow geometry and release clip ownership when the enclosing bake ends. */
function frameReader(scene: ChronoScene, receiver: Receiver, source: Layer, clip?: MeshDeformationClip) {
  const cached = new Map<number, ReturnType<typeof create>>()
  const uvKey = surfaceMaskGeometryKey(receiver.mesh2d.geometry)
  function create(time: number) {
    const overrides = evaluateSceneFrame(scene, time).overrides, evaluated = materializeRenderScene(scene, overrides)
    const target = evaluated.layers.find(l => l.id === receiver.id)!, driver = evaluated.layers.find(l => l.id === source.id)!
    const geometry = target.mesh2d!.geometry
    if (surfaceMaskGeometryKey(geometry) !== uvKey) throw new Error('The receiver UV topology changes during the bake.')
    const world = createLayerWorldMatrixResolver(evaluated, time, overrides)
    const inverse = world(target).invert()
    const deformation = resolveMesh2DDeformation(target, clip, time)
    if (deformation.status !== 'rest' && deformation.status !== 'playing') throw new Error('The receiver deformation clip is unavailable or stale.')
    return { geometry, inverse, positions: deformation.positions ?? geometry.positions,
      driverPoint: world(driver).applyToPoint({ x: driver.transform.anchorX, y: driver.transform.anchorY }),
      driverDirection: world(driver).applyToVector({ x: 1, y: 0 }) }
  }
  return (time: number) => {
    const existing = cached.get(time)
    if (existing) return existing
    const frame = create(time)
    cached.set(time, frame)
    if (cached.size > 2) cached.delete(cached.keys().next().value!)
    return frame
  }
}

type FrameReader = ReturnType<typeof frameReader>
type PreparedFrame = ReturnType<FrameReader>

/** The first profile uses generated, unambiguous planar UVs. Comparing each
 * UV to the source plane also rejects overlapping/imported atlas layouts until
 * a UV island-aware projector is supported. Accepts either axis reflection. */
function assertPlanarUV(geometry: Receiver['mesh2d']['geometry']) {
  const { positions, uvs } = geometry
  const bounds = geometry.textureReferenceBounds ?? computeMesh2DLocalBounds(geometry)
  if (!bounds || bounds.width <= 1e-7 || bounds.height <= 1e-7 || positions.length !== uvs.length)
    throw new Error('Surface bake requires a nondegenerate Mesh2D UV layout.')
  const mirroredX = Math.abs(uvs[0] - (1 - (positions[0] - bounds.x) / bounds.width)) < Math.abs(uvs[0] - (positions[0] - bounds.x) / bounds.width)
  const mirroredY = Math.abs(uvs[1] - (1 - (positions[1] - bounds.y) / bounds.height)) < Math.abs(uvs[1] - (positions[1] - bounds.y) / bounds.height)
  for (let i = 0; i < uvs.length; i += 2) {
    const u = (positions[i] - bounds.x) / bounds.width, v = (positions[i + 1] - bounds.y) / bounds.height
    if (Math.abs(uvs[i] - (mirroredX ? 1 - u : u)) > 1e-5 || Math.abs(uvs[i + 1] - (mirroredY ? 1 - v : v)) > 1e-5)
      throw new Error('Surface bake currently requires generated planar UVs. Use a fresh Grid or boundary mesh.')
  }
}

/** Project an oriented circular world-space brush into normalized UV vectors.
 * A missing triangle records no coverage. */
function projectStamp(frame: PreparedFrame, point: Vec2, direction: Vec2, timeMs: number, recipe: SurfaceMaskRecipe): SurfaceStamp | null {
  const directionAngle = Math.hypot(direction.x, direction.y) > 1e-9 ? Math.atan2(direction.y, direction.x) : 0
  const angle = directionAngle + (recipe.angleDeg ?? 0) * Math.PI / 180
  const x = Math.cos(angle), y = Math.sin(angle), r = recipe.sizePx / 2, minor = r * (recipe.aspect ?? 1)
  const offset = frame.inverse.applyToVector({ x: x * (recipe.offsetX ?? 0) - y * (recipe.offsetY ?? 0),
    y: y * (recipe.offsetX ?? 0) + x * (recipe.offsetY ?? 0) })
  const result = projectMeshSurface(frame.geometry, frame.positions, { x: point.x + offset.x, y: point.y + offset.y },
    frame.inverse.applyToVector({ x: x * r, y: y * r }),
    frame.inverse.applyToVector({ x: -y * minor, y: x * minor }))
  return result ? { ...result, timeMs, strength: recipe.strength } : null
}

/** Fixed-step authoring sampler. Distance follows movement relative to the
 * receiver; residual distance carries between samples so stopped sources do
 * not deposit extra marks. Exact projected contact time is preserved. */
async function sampleMotion(recipe: SurfaceMaskRecipe, frame: FrameReader, add: (stamp: SurfaceStamp | null) => void,
  yieldProgress: (index: number, count: number) => Promise<void>) {
  const count = Math.ceil((recipe.endMs - recipe.startMs) / MOTION_STEP_MS)
  let time = recipe.startMs
  const initial = frame(time)
  let last = initial.inverse.applyToPoint(initial.driverPoint), remaining = recipe.spacingPx
  add(projectStamp(initial, last, initial.driverDirection, time, recipe))
  for (let index = 1; index <= count; index++) {
    if (index % 32 === 0) await yieldProgress(index, count)
    const currentTime = Math.min(recipe.endMs, recipe.startMs + index * MOTION_STEP_MS)
    const next = frame(currentTime), point = next.inverse.applyToPoint(next.driverPoint)
    const dx = point.x - last.x, dy = point.y - last.y, distance = Math.hypot(dx, dy)
    const direction = next.inverse.invert().applyToVector({ x: dx, y: dy })
    if (recipe.rule === 'follow') add(projectStamp(next, point, next.driverDirection, currentTime, recipe)
      ?? { timeMs: currentTime, u: 0, v: 0, ux: 0, uy: 0, vx: 0, vy: 0, strength: 0 })
    else {
      if (distance / recipe.spacingPx > SURFACE_MASK_STAMP_LIMIT) throw new Error('Movement exceeds the stamp budget.')
      for (; remaining <= distance; remaining += recipe.spacingPx) {
        const eventTime = time + (currentTime - time) * (remaining / distance), f = frame(eventTime)
        add(projectStamp(f, f.inverse.applyToPoint(f.driverPoint), direction, eventTime, recipe))
      }
      remaining -= distance
    }
    time = currentTime; last = point
  }
}

async function sampleParticles(scene: ChronoScene, source: Layer, targetId: string, recipe: SurfaceMaskRecipe, frame: FrameReader,
  add: (stamp: SurfaceStamp | null) => void, signal: AbortSignal, yieldProgress: (index: number, count: number) => Promise<void>) {
  const simulation = source.particleEmitter?.simulation, playback = source.particleEmitter?.playback
  const asset = scene.assets.find(asset => asset.id === playback?.assetId)
  if (!simulation || simulation.asset.topology.spatialMode !== 'plane2d' || !playback?.enabled || !asset)
    throw new Error('Apply a 2D particle Bake to the source before baking its surface mask.')
  if (new ParticleProgramCompiler().compile(simulation).sourceHash !== playback.sourceHash ||
      particleSceneDependencyHash(scene, simulation, source.id) !== playback.dependencyHash)
    throw new Error('The particle source changed. Re-bake its playback first.')
  const lease = await particlePlaybackAssetService.acquire(asset, { signal })
  try {
    const clip = lease.value, origin = source.startMs ?? 0, step = 1000 / clip.identity.stepHz, meters = simulation.settings.metersPerPixel
    if (clip.identity.sourceHash !== evaluatedParticleSourceHash(playback.sourceHash, playback.dependencyHash) || clip.dependencyHash !== playback.dependencyHash)
      throw new Error('The particle playback does not match its source.')
    const last = Math.min(Math.round(simulation.settings.durationSeconds * clip.identity.stepHz), Math.ceil((recipe.endMs - origin) / step))
    const first = Math.max(0, Math.floor((recipe.startMs - origin) / step))
    if (last >= first && (clip.firstTick > first || clip.lastTick < last))
      throw new Error('The particle bake does not cover the requested range.')
    const touched = new Set<string>()
    for (let tick = first, work = 0; tick <= last; tick++) {
      if (tick % 16 === 0) await yieldProgress(tick - first, last - first)
      const snapshot = clip.frame(tick)!
      if (recipe.rule === 'particleHit') for (const hit of snapshot.hits) {
        const time = origin + hit.timeSeconds * 1000
        if (hit.targetObjectId !== targetId || time < recipe.startMs || time > recipe.endMs) continue
        const thickness = (simulation.colliders.find(c => c.id === hit.colliderId)?.thicknessMeters ?? 0) / 2
        const f = frame(time), point = f.inverse.applyToPoint({
          x: (hit.point[0] - hit.normal[0] * thickness) / meters,
          y: (hit.point[1] - hit.normal[1] * thickness) / meters,
        })
        add(projectStamp(f, point, { x: hit.incomingRelativeVelocity[0], y: hit.incomingRelativeVelocity[1] }, time, recipe))
      }
      else {
        const time = origin + snapshot.timeSeconds * 1000
        if (time < recipe.startMs || time > recipe.endMs) continue
        const f = frame(time)
        for (const particle of snapshot.particles) if (particle.alive && !touched.has(particle.particleId)) {
          work += f.geometry.topology.triangleIndices.length / 3
          if (work > MAX_SAMPLES * 32) throw new Error('Particle projection exceeds the sample budget. Shorten the range.')
          const point = f.inverse.applyToPoint({ x: particle.position[0] / meters, y: particle.position[1] / meters })
          const stamp = projectStamp(f, point, { x: particle.velocity[0], y: particle.velocity[1] }, time, recipe)
          if (stamp) { add(stamp); touched.add(particle.particleId) }
        }
      }
    }
  } finally { lease.release() }
}

/** One BakeService adapter. Evaluates in fixed composition time, borrows any
 * existing clips and emits a sparse versioned asset without mutating source. */
export class SurfaceMaskBakeAdapter implements BakeAdapter<SurfaceMaskBakeRequest, SurfaceMaskClip> {
  readonly kind = 'meshSurfaceMask'
  constructor(private readonly scene: ChronoScene) {}

  async prepare(request: SurfaceMaskBakeRequest, context: BakePreparationContext): Promise<SurfaceMaskClip> {
    if (context.signal.aborted) throw new Error('Surface mask bake cancelled.')
    const { receiver, source } = resolveInputs(this.scene, request), recipe = structuredClone(request.recipe)
    const geometry = receiver.mesh2d.geometry
    assertPlanarUV(geometry)
    const geometryKey = surfaceMaskGeometryKey(geometry), sourceKey = surfaceMaskSourceKey(this.scene, request)
    const deformation = receiver.mesh2d.deformation?.assetId
    const deformationAsset = this.scene.assets.find(a => a.id === deformation)
    if (deformation && !deformationAsset) throw new Error('The receiver deformation asset is missing.')
    const lease = deformationAsset ? await meshDeformationAssetService.acquire(deformationAsset, { signal: context.signal }) : undefined
    const stamps: SurfaceStamp[] = []
    const add = (stamp: SurfaceStamp | null) => {
      if (!stamp) return
      if (stamps.length >= SURFACE_MASK_STAMP_LIMIT) throw new Error('Surface mask exceeds the stamp limit. Reduce the range or increase spacing.')
      stamps.push(stamp)
    }
    const progress = async (index: number, count: number) => {
      if (context.signal.aborted) throw new Error('Surface mask bake cancelled.')
      context.reportProgress({ value: Math.min(.95, index / Math.max(1, count)), phase: 'sample', message: `${stamps.length} surface stamps` })
      await new Promise<void>(resolve => setTimeout(resolve, 0))
    }
    try {
      const frame = frameReader(this.scene, receiver, source, lease?.value)
      if (recipe.rule === 'particleProjection' || recipe.rule === 'particleHit')
        await sampleParticles(this.scene, source, receiver.id, recipe, frame, add, context.signal, progress)
      else await sampleMotion(recipe, frame, add, progress)
      if (context.signal.aborted) throw new Error('Surface mask bake cancelled.')
      if (!stamps.some(stamp => stamp.strength > 0)) throw new Error('No surface contact in this range. Check the selected source and its movement.')
      stamps.sort((a, b) => a.timeMs - b.timeMs)
      const clip: SurfaceMaskClip = { version: 1, recipe, geometryKey, sourceKey, stamps }
      assertSurfaceMaskClip(clip)
      return clip
    } finally { lease?.release() }
  }
}
