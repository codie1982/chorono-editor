// ── ParticleRendererPlugin ─────────────────────────────────────────────────────
//
// LayerRendererPlugin for 'particleEmitter' layers.
// Stateless: computes particles from (config, seed, timeMs) each frame.
// Same inputs → same output — timeline scrubbing works correctly.

import type { Layer } from '@/lib/types'
import type { LayerRendererPlugin } from '@/lib/registry/LayerRendererRegistry'
import type { RenderContext } from '@/lib/render/RenderContext'
import type { ParticleEmitterData } from '@/lib/particles/types'
import { computeSpawnParams } from '@/lib/particles/runtime/ParticleSpawner'
import { ParticleEvaluator } from '@/lib/particles/runtime/ParticleEvaluator'
import { paintParticleBatch } from './particlePaint'
import { renderParticleSimulation, drawParticleSimulationOverlay } from './particleSimulationPaint'
import { resolveDisplayTransform } from '@/lib/render/resolveDisplayTransform'
import { gpuCapabilities } from '@/lib/render/gpu/GPUCapabilities'
import { GPUCompositor } from '@/lib/render/gpu/GPUCompositor'
import { WebGLInstancedQuadBackend } from '@/lib/render/gpu/particles/WebGLInstancedQuadBackend'
import type { ParticleGPUBackend } from '@/lib/render/gpu/particles/ParticleGPUBackend'

function renderParticles(canvas: CanvasRenderingContext2D, cfg: ParticleEmitterData, timeMs: number, layerStartMs: number,
  sourceCtx?: { allLayers: Layer[]; particleLayerX: number; particleLayerY: number }): void {
  const relativeTime = Math.max(0, timeMs - layerStartMs)
  const instances = computeSpawnParams(cfg, relativeTime, undefined, sourceCtx)
  const evaluator = new ParticleEvaluator(cfg)
  paintParticleBatch(canvas, cfg, instances, particle => {
    if (!particle.isAlive(relativeTime)) return false
    evaluator.evaluate(particle, relativeTime)
    return true
  })
}

// ── Plugin export ─────────────────────────────────────────────────────────────

// ── GPU path ────────────────────────────────────────────────────────────────────
// Lazy, app-wide backend. Probed once: if WebGL with instancing is available we
// render particles on the GPU; otherwise this stays null and every emitter uses
// the CPU renderParticles() path above, unchanged.

let gpuBackend:  ParticleGPUBackend | null = null
let gpuAttempted = false

function getGPUBackend(): ParticleGPUBackend | null {
  if (gpuAttempted) return gpuBackend
  gpuAttempted = true

  const cap = gpuCapabilities.getReport()
  if (cap.tier === 'none' || !cap.supportsInstancing) return null

  try {
    gpuBackend = new WebGLInstancedQuadBackend(cap)
  } catch {
    gpuBackend = null   // shader / context failure → silent CPU fallback
  }
  return gpuBackend
}

/**
 * Renders an emitter on the GPU. Returns false (caller falls back to CPU) when
 * no backend is available, the context is lost, or the draw fails.
 */
function renderParticlesGPU(
  ctx:          RenderContext,
  layer:        Layer,
  cfg:          ParticleEmitterData,
  layerStartMs: number,
  sourceCtx:    { allLayers: Layer[]; particleLayerX: number; particleLayerY: number },
): boolean {
  const backend = getGPUBackend()
  if (!backend || backend.contextLost) return false

  const relativeTime = Math.max(0, ctx.timeMs - layerStartMs)
  const instances = computeSpawnParams(cfg, relativeTime, undefined, sourceCtx)
  if (instances.length === 0) return true   // handled by GPU path (nothing to draw)

  const evaluator = new ParticleEvaluator(cfg)
  for (const p of instances) {
    if (p.isAlive(relativeTime)) evaluator.evaluate(p, relativeTime)
  }

  const dest = ctx.canvas
  const dt = resolveDisplayTransform(layer, ctx.scene, ctx.timeMs, ctx.overrides)
  const basis = typeof dest.getTransform === 'function' ? dest.getTransform() : undefined

  const ok = backend.draw({
    instances,
    cfg,
    relativeTime,
    compositionW:     ctx.scene.composition.width,
    compositionH:     ctx.scene.composition.height,
    backingW:         dest.canvas.width,
    backingH:         dest.canvas.height,
    layerAlpha:       dest.globalAlpha,
    localToBacking:   basis && { a:basis.a, b:basis.b, c:basis.c, d:basis.d, e:basis.e, f:basis.f },
    displayTransform: dt,
    anchorX:          layer.transform.anchorX,
    anchorY:          layer.transform.anchorY,
  })
  if (!ok) return false

  GPUCompositor.composite(backend.canvas, dest, cfg.rendering.blendMode)
  return true
}

// ── Plugin export ─────────────────────────────────────────────────────────────

export const particleRendererPlugin: LayerRendererPlugin = {
  id: 'particle-emitter-renderer',
  // Emission source layers supply geometry, not decoded pixel media.
  nativeMediaFree: layer => layer.particleEmitter?.mode !== 'simulation',
  mediaDependencies: layer => ({ layerIds: layer.particleEmitter?.mode === 'simulation' ? [...(layer.particleEmitter.simulation?.colliders.map(collider => collider.objectId) ?? []), ...Object.values(layer.particleEmitter.simulation?.asset.parameters ?? {}).flatMap(parameters => parameters.sourceLayerId ? [parameters.sourceLayerId] : [])] : [] }),
  renderEditorOverlay: drawParticleSimulationOverlay,

  supports(layer: Layer): boolean {
    return layer.type === 'particleEmitter' && !!(layer as any).particleEmitter
  },

  render(ctx: RenderContext, layer: Layer): void {
    const authored = layer.particleEmitter
    if (!authored) return
    if (authored.mode === 'simulation') { renderParticleSimulation(ctx, layer); return }
    const cfg: ParticleEmitterData = { ...authored, emitter: { ...authored.emitter,
      maxParticles: Math.max(0, Math.min(10000, Math.floor(authored.emitter.maxParticles))) } }

    const layerStartMs = layer.startMs ?? 0

    // Referenced path/source geometry uses the same evaluated scene and
    // world matrices as the canvas, then maps into emitter-local positions.
    const sourceCtx = {
      allLayers:      ctx.scene.layers,
      particleLayerX: layer.transform.x,
      particleLayerY: layer.transform.y,
      particleLayerId: layer.id,
      scene: ctx.scene,
      timeMs: ctx.timeMs,
      overrides: ctx.overrides,
    }

    if (renderParticlesGPU(ctx, layer, cfg, layerStartMs, sourceCtx)) return

    renderParticles(ctx.canvas, cfg, ctx.timeMs, layerStartMs, sourceCtx)
  },
}
