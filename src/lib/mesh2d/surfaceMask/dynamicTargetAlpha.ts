import type { ChronoScene, Layer } from '../../types'
import { assetSourcePool } from '../../asset/sources'
import { visualAssetService } from '../../asset/visual/VisualAssetService'
import type { VisualLease } from '../../asset/visual/types'
import { createLayerWorldMatrixResolver } from '../../geometry/resolveLayerWorldMatrix'
import { rendererRegistry } from '../../registry'
import { CanvasRenderer } from '../../render/CanvasRenderer'
import { withMediaFrame } from '../../render/media/withMediaFrame'
import { VisualMediaSession } from '../../render/media/VisualMediaSession'
import { renderSurfacePool, type CanvasSurfaceLease } from '../../render/resources/CanvasSurfacePool'
import { layerDrawActive } from '../../render/visibility/LayerDrawVisibility'
import type { prepareRenderFrame } from '../../render/prepareRenderFrame'
import type { acquireSurfaceParticlePlayback } from './surfaceParticles'
import type { DynamicMeshTarget } from './dynamicMask'
import { heldParticlePlaybackTick } from '../../particles/playback/ParticlePlaybackClip'

type Frame = ReturnType<typeof prepareRenderFrame>
type Particles = Awaited<ReturnType<typeof acquireSurfaceParticlePlayback>>

/** Keep a target's render ancestry and all borrowed source references. Other
 * drawables and their mask consumption flags stay hidden in the capture. */
function captureScene(scene: ChronoScene, target: Layer): ChronoScene {
  const visible = new Set([target.id])
  let parentId = target.parentId
  while (parentId && !visible.has(parentId)) {
    visible.add(parentId)
    parentId = scene.layers.find(layer => layer.id === parentId)?.parentId
  }
  return { ...scene, layers: scene.layers.map(layer => ({
    ...layer, hidden: layer.hidden || !visible.has(layer.id), solo: false,
    masks: visible.has(layer.id) ? layer.masks : undefined,
    particleEmitter: undefined,
  })) }
}

/** Captures 2D output silhouette alpha in composition coordinates, including
 * native textures and layer masks. Auxiliary stamps use normalized target-local
 * paint bounds. A leased 256–1024px backing and media session live only for
 * the current bake and are released once, including on partial failure. */
export class DynamicTargetAlpha {
  private constructor(
    private readonly source: ChronoScene,
    private readonly target: DynamicMeshTarget,
    private readonly surface: CanvasSurfaceLease,
    private readonly renderer: CanvasRenderer,
    private readonly media: VisualMediaSession,
    private readonly signal: AbortSignal,
    private readonly pattern?: VisualLease,
    private readonly particles?: Particles,
  ) { this.media.start() }

  /** Resolve and pin an explicit pattern using the shared image owner. */
  static async acquire(scene: ChronoScene, layer: Layer, target: DynamicMeshTarget, resolution: number, signal: AbortSignal,
    particles?: Particles): Promise<DynamicTargetAlpha> {
    const asset = scene.assets.find(asset => asset.id === target.maskAssetId)
    if (target.maskAssetId && asset?.type !== 'image') throw new Error('Choose an image for the target contact pattern.')
    const pattern = asset ? await assetSourcePool.withAssets([asset], () => visualAssetService.acquire(asset, { signal })) : undefined
    let surface: CanvasSurfaceLease | undefined
    try {
      const { width, height } = scene.composition, scale = Math.min(1, resolution * 2 / Math.max(width, height))
      surface = renderSurfacePool.acquire(Math.max(1, Math.ceil(width * scale)), Math.max(1, Math.ceil(height * scale)))
      return new DynamicTargetAlpha(captureScene(scene, layer), target, surface, new CanvasRenderer(), new VisualMediaSession(), signal, pattern, particles)
    } catch (error) { pattern?.release(); surface?.release(); throw error }
  }

  /** Borrow one frame's immutable alpha readback. Adjacent target captures
   * are combined by the UV rasterizer and never retained past the sample. */
  async sample(frame: Frame, spend: (pixels: number) => void): Promise<((x: number, y: number) => number) | undefined> {
    const layer = frame.index.get(this.target.layerId)
    if (!layer || !layerDrawActive(layer, frame.timeMs)) return
    const { context, canvas } = this.surface
    const { width, height } = canvas
    const scaleX = width / frame.scene.composition.width, scaleY = height / frame.scene.composition.height
    spend(width * height)
    context.clearRect(0, 0, width, height)
    context.save()
    try {
      context.scale(scaleX, scaleY)
      if (this.particles) this.drawParticles(context, frame.timeMs, spend)
      else await withMediaFrame(this.source, frame.timeMs, context, {
        overrides: frame.overrides, includeBackground: false, signal: this.signal,
      }, (assets, overrides) => {
        this.renderer.render(context, this.source, frame.timeMs, null, assets, {
          overrides, output: true, renderMode: 'preview', background: 'transparent', optimizePaint: false,
          backing: { scaleX, scaleY, width, height },
        })
      }, this.media)
      if (this.pattern && !this.particles) {
        const bounds = rendererRegistry.find(layer)?.paint?.localBounds?.(layer, context) ?? { x: 0, y: 0, width: layer.size?.width ?? 0, height: layer.size?.height ?? 0 }
        context.globalCompositeOperation = 'destination-in'
        createLayerWorldMatrixResolver(frame.scene, frame.timeMs, frame.overrides)(layer).applyToCanvas(context)
        context.drawImage(this.pattern.value.element, bounds.x, bounds.y, bounds.width, bounds.height)
      }
    } finally { context.restore() }
    const pixels = context.getImageData(0, 0, width, height).data
    return (x, y) => {
      const px = Math.floor(x * scaleX), py = Math.floor(y * scaleY)
      return px >= 0 && py >= 0 && px < width && py < height ? pixels[(py * width + px) * 4 + 3] : 0
    }
  }

  /** Paint applied fixed-step particle frames at their authored world size.
   * Explicit alpha patterns are stamped per alive particle. */
  private drawParticles(context: CanvasRenderingContext2D, timeMs: number, spend: (pixels: number) => void): void {
    const { clip, origin, maxTick, meters } = this.particles!
    if (timeMs < origin) return
    const tick = heldParticlePlaybackTick(timeMs, origin, clip.identity.stepHz)
    if (tick > maxTick) return
    const snapshot = clip.frame(tick)
    if (!snapshot) return
    const radius = this.target.radiusPx ?? 4
    spend(snapshot.particles.length * Math.max(1, Math.ceil(radius)))
    context.fillStyle = '#000000'
    for (const particle of snapshot.particles) {
      if (!particle.alive) continue
      const x = particle.position[0] / meters, y = particle.position[1] / meters
      if (this.pattern) context.drawImage(this.pattern.value.element, x - radius, y - radius, radius * 2, radius * 2)
      else {
        context.beginPath()
        context.arc(x, y, radius, 0, Math.PI * 2)
        context.fill()
      }
    }
  }

  /** Drop every job-owned render/decoder lease. */
  release(): void { this.media.stop(); this.surface.release(); this.pattern?.release(); this.particles?.release() }
}
