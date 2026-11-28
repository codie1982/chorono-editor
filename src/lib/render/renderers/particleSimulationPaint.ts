import { drawParticleProxyOverlay } from './particleProxyOverlay'
import type { Layer } from '@/lib/types'
import type { RenderContext } from '../RenderContext'
import { resolveLayerWorldMatrix } from '@/lib/geometry/resolveLayerWorldMatrix'
import { projectParticlePosition } from '@/lib/particles/adapters/ParticleProjection'
import { ParticleInstance } from '@/lib/particles/runtime/ParticleInstance'
import { ParticleEvaluator } from '@/lib/particles/runtime/ParticleEvaluator'
import { ParticleRandom } from '@/lib/particles/runtime/ParticleRandom'
import { hashCanonicalRecords } from '@/lib/hash/CanonicalRecordHash'
import { paintParticleBatch } from './particlePaint'

/** Draw exact fixed-tick states using existing visual curves/shapes. CPU reference has no implicit GPU solver fallback. */
export function renderParticleSimulation(ctx: RenderContext, layer: Layer): void {
  const cfg = layer.particleEmitter!, source = cfg.simulation
  if (!source) throw new Error('Simulation source is missing')
  const frames = ctx.assets.particleFrames
  const frame = frames?.request(ctx.sourceScene ?? ctx.scene, layer, ctx.timeMs)
  if (!frame) {
    if (ctx.assets.finalOutput) throw new Error(frames?.getStatus(layer.id).error ?? 'Particle simulation frame has not been prepared')
    if (ctx.renderMode !== 'editor') return
    ctx.canvas.save(); ctx.canvas.fillStyle = '#fbbf24'; ctx.canvas.font = '12px sans-serif'
    ctx.canvas.fillText(frames?.getStatus(layer.id).error ?? 'Preparing particle simulation…', 0, 0); ctx.canvas.restore(); return
  }
  const inverse = resolveLayerWorldMatrix(layer, ctx.scene, ctx.timeMs, ctx.overrides, ctx.layerIndex).invert()
  const evaluator = new ParticleEvaluator(cfg)
  const instances = frame.particles.filter(particle => particle.alive).map(particle => {
    // Draw-only RNG is independently addressed; the uint64 inspection ID stays a string.
    const random = new ParticleRandom(parseInt(hashCanonicalRecords('particle-appearance-v1', [String(source.instance.seed), particle.particleId]).slice(0, 8), 16))
    const palette = cfg.particle.palette ?? []
    const size = random.range(cfg.particle.size.min, cfg.particle.size.max)
    const color = cfg.particle.colorMode === 'palette' || cfg.particle.colorMode === 'random' ? palette.length ? random.pick(palette) : cfg.particle.color : cfg.particle.color
    const instance = new ParticleInstance({ id: 0, birthTimeMs: particle.birthTimeSeconds * 1000, lifetimeMs: particle.lifetimeSeconds * 1000,
      basePosition: projectParticlePosition(particle.position, source.settings.metersPerPixel, inverse), baseSize: size,
      baseRotation: random.range(0, 360) * cfg.random.rotationRandomness,
      rotationVelocity: random.range(cfg.animation.rotationVelocity?.min ?? 0, cfg.animation.rotationVelocity?.max ?? 0),
      baseColor: color ?? { r: 255, g: 255, b: 255, a: 255 }, shape: cfg.particle.shape, seedPhase: 0, positionTarget: { x: 0, y: 0 } })
    evaluator.evaluateAppearance(instance, frame.timeSeconds * 1000)
    return instance
  })
  paintParticleBatch(ctx.canvas, cfg, instances)
  if (ctx.renderMode === 'editor' && frames?.getStatus(layer.id).state === 'preparing') {
    ctx.canvas.save(); ctx.canvas.fillStyle = '#fbbf24'; ctx.canvas.font = '12px sans-serif'
    ctx.canvas.fillText(`Solving · last complete tick ${frame.tick}`, 0, -15); ctx.canvas.restore()
  }
}

/** Selected ID gizmos are view-only: position, 0.1-second velocity vector, contact points and world normals. Never exported. */
export function drawParticleSimulationOverlay(ctx: RenderContext, layer: Layer): void {
  if (layer.particleEmitter?.mode !== 'simulation' || !layer.particleEmitter.simulation) return
  drawParticleProxyOverlay(ctx, layer)
  const frames = ctx.assets.particleFrames, frame = frames?.frame(layer.id), selected = frames?.getStatus(layer.id).selectedParticleId
  if (!frame || !selected) return
  const particle = frame.particles.find(particle => particle.particleId === selected)
  if (!particle) return
  const inverse = resolveLayerWorldMatrix(layer, ctx.scene, ctx.timeMs, ctx.overrides, ctx.layerIndex).invert()
  const project = (point: typeof particle.position) => projectParticlePosition(point, layer.particleEmitter!.simulation!.settings.metersPerPixel, inverse)
  const p = project(particle.position)
  const velocityEnd = particle.position.length === 2 ? [particle.position[0] + particle.velocity[0] * .1, particle.position[1] + particle.velocity[1] * .1] as const
    : [particle.position[0] + particle.velocity[0] * .1, particle.position[1] + particle.velocity[1] * .1, particle.position[2] + particle.velocity[2]! * .1] as const
  const end = project(velocityEnd), canvas = ctx.canvas
  canvas.save(); canvas.strokeStyle = '#38bdf8'; canvas.fillStyle = '#38bdf8'; canvas.lineWidth = 1.5 / Math.max(.01, ctx.displayScale)
  canvas.beginPath(); canvas.arc(p.x, p.y, 7, 0, Math.PI * 2); canvas.moveTo(p.x, p.y); canvas.lineTo(end.x, end.y); canvas.stroke()
  canvas.font = '12px sans-serif'; canvas.fillText(`ID ${selected}`, p.x + 10, p.y - 10)
  canvas.strokeStyle = '#fbbf24'
  for (const hit of frame.hits.filter(hit => hit.particleId === selected)) {
    const at = project(hit.point), normalEnd = hit.point.length === 2 ? [hit.point[0] + hit.normal[0] * .1, hit.point[1] + hit.normal[1] * .1] as const
      : [hit.point[0] + hit.normal[0] * .1, hit.point[1] + hit.normal[1] * .1, hit.point[2] + hit.normal[2]! * .1] as const
    const normal = project(normalEnd)
    canvas.beginPath(); canvas.arc(at.x, at.y, 3, 0, Math.PI * 2); canvas.moveTo(at.x, at.y); canvas.lineTo(normal.x, normal.y); canvas.stroke()
  }
  canvas.restore()
}
