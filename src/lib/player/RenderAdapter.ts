// ── RenderAdapter ─────────────────────────────────────────────────────────────
//
// Abstract render surface for ChronoPlayer. Keeps the player core renderer-
// agnostic: the web adapter draws with the editor's CanvasRenderer (zero
// duplication, pixel-identical to the editor via renderMode='preview'), while
// native backends (Skia / Metal) can implement the same interface later.
//
// OOP per coding_standards_oop: abstract base first, concrete adapters extend.

import type { ChronoScene } from '@/lib/types'
import type { AssetElementMap } from '@/lib/renderer'
import type { OverrideMap } from '@/lib/evaluator'
import type { ParamValueMap } from '@/lib/runtime/paramResolver'
import { canvasRenderer, type CanvasRenderer } from '@/lib/render/CanvasRenderer'
import { VisualMediaSession } from '@/lib/render/media/VisualMediaSession'
import { syncVideoFrame } from '@/lib/render/media/syncVideoFrame'
import { HdrPlayerOutput } from './HdrPlayerOutput'

export interface RenderFrame {
  scene: ChronoScene
  timeMs: number
  overrides: OverrideMap
  paramValues: ParamValueMap
  assets: AssetElementMap
}

export abstract class RenderAdapter {
  /** Draw one fully-evaluated frame. */
  abstract render(frame: RenderFrame): void
  /** Release resources owned by this adapter. Default backends own no resources. */
  dispose?(): void {}
}

/** Optional, paired web presentation surfaces. The caller owns both DOM
 * canvases and may observe the range actually presented. */
export interface CanvasRenderAdapterOptions {
  hdrCanvas?: HTMLCanvasElement
  hdrEnabled?: boolean
  onDynamicRangeChange?: (range: 'sdr' | 'hdr') => void
  /** A nested visual has its own authored pivot and layers over transparency. */
  background?: 'scene' | 'transparent'
  /** A host compositing this canvas should repaint after media invalidation. */
  onResourceRedraw?: () => void
}

/**
 * Web preview adapter with independent media consumer ownership. Readiness
 * redraws the latest evaluated snapshot without ticking the runtime again.
 * Explicit legacy ready Maps remain externally owned. dispose cancels pending
 * redraw and releases this adapter's pins; it never disposes the shared service.
 */
export class CanvasRenderAdapter extends RenderAdapter {
  private readonly _ctx: CanvasRenderingContext2D
  private readonly media = new VisualMediaSession()
  private readonly hdr?: HdrPlayerOutput
  private current: RenderFrame | null = null
  private redraw: number | null = null
  private range: 'sdr' | 'hdr' = 'sdr'

  /** Borrow the SDR context and optional WebGPU display. Readiness schedules
   * one draw of the latest evaluated frame, including while paused. */
  constructor(ctx: CanvasRenderingContext2D, private readonly options: CanvasRenderAdapterOptions = {}) {
    super()
    this._ctx = ctx
    const { hdrCanvas } = options
    if (hdrCanvas && hdrCanvas !== ctx.canvas && typeof matchMedia === 'function') {
      hdrCanvas.hidden = true
      this.hdr = new HdrPlayerOutput(hdrCanvas, ctx.canvas, this.invalidate, options.hdrEnabled ?? true)
    }
    this.media.start(this.invalidate)
  }

  get ctx(): CanvasRenderingContext2D {
    return this._ctx
  }

  /** Enable automatic HDR negotiation or select standard output. */
  setHdrEnabled(enabled: boolean): void { this.hdr?.setEnabled(enabled) }

  /** Draw the latest borrowed frame, preparing this player's own scoped clips. */
  render(frame: RenderFrame): void {
    this.current = frame
    // A managed editor view is never this player's media lifetime/clip scope.
    // Explicit legacy ready maps remain borrowed from their external owner.
    const assets = !frame.assets.media && frame.assets.size ? frame.assets : this.media.elements()
    syncVideoFrame(frame.scene, assets, frame.timeMs, { playing: false, speed: 1, overrides: frame.overrides })
    const paint = (renderer: CanvasRenderer, context: CanvasRenderingContext2D) =>
      renderer.render(context, frame.scene, frame.timeMs, null, assets,
        { overrides: frame.overrides, paramValues: frame.paramValues, renderMode: 'preview', background: this.options.background })
    // These passes contain RGBA8 intermediates. Present such scenes with their
    // existing SDR effect pipeline until those intermediates can retain HDR.
    const range = this.hdr && !frame.scene.layers.some(layer =>
      layer.model3d?.realtimeEngine === 'gpu-webgpu-clustered' ||
      layer.effectsChain?.some(effect => effect.enabled) || (layer.motionBlur?.enabled && !layer.motionBlur.baked))
      && this.hdr.present(paint) ? 'hdr' : 'sdr'
    if (range === 'sdr') paint(canvasRenderer, this._ctx)
    this.show(range)
  }

  /** Redraw the latest frame after resources or the display configuration change. */
  private invalidate = (): void => {
    if (this.redraw !== null || !this.current) return
    this.redraw = requestAnimationFrame(() => {
      this.redraw = null
      if (!this.current) return
      this.render(this.current)
      this.options.onResourceRedraw?.()
    })
  }

  /** Only switch DOM surfaces and notify the host after a frame was presented. */
  private show(range: 'sdr' | 'hdr'): void {
    if (this.range === range || !this.options.hdrCanvas) return
    this.range = range
    this._ctx.canvas.hidden = range === 'hdr'
    this.options.hdrCanvas.hidden = range === 'sdr'
    this.options.onDynamicRangeChange?.(range)
  }

  /** Cancel redraw and release only this player's independent media consumer. */
  dispose(): void {
    if (this.redraw !== null) cancelAnimationFrame(this.redraw)
    this.redraw = null; this.current = null
    this.hdr?.dispose()
    this.show('sdr')
    this.media.stop()
  }
}
