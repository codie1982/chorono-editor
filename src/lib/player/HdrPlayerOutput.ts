import { CanvasRenderer } from '../render/CanvasRenderer'
import { createExtendedCanvasContext } from '../render/color/ExtendedCanvas'
import { CanvasSurfacePool } from '../render/resources/CanvasSurfacePool'
import { editorResourceBudget, type ResourceReservation } from '../resources/budget'

// Browser boundary for the subset of WebGPU used by the presenter. The runtime
// and renderer contracts do not expose device handles.
type CanvasConfiguration = {
  device: PresentationDevice
  format: 'rgba16float'
  usage: number
  colorSpace: 'srgb'
  alphaMode: 'premultiplied'
  toneMapping: { mode: 'extended' }
}
interface PresentationContext {
  configure(options: CanvasConfiguration): void
  getConfiguration?(): CanvasConfiguration | null
  getCurrentTexture(): object
  unconfigure(): void
}
interface PresentationDevice extends EventTarget {
  readonly limits: { maxTextureDimension2D: number }
  readonly lost: Promise<unknown>
  readonly queue: {
    copyExternalImageToTexture(source: { source: HTMLCanvasElement },
      destination: { texture: object; colorSpace: 'srgb'; premultipliedAlpha: true },
      size: { width: number; height: number }): void
  }
  pushErrorScope(filter: 'validation'): void
  popErrorScope(): Promise<{ message: string } | null>
  destroy(): void
}
type PresentationNavigator = Navigator & {
  gpu?: { requestAdapter(): Promise<{ requestDevice(): Promise<PresentationDevice> } | null> }
}

/** Owns a float16 Canvas2D composition and WebGPU display surface for one
 * player. The browser receives extended sRGB directly by image copy. Setup is
 * opportunistic and asynchronous; stale devices are destroyed and a failed
 * capability probe leaves the SDR renderer available for the entire session. */
export class HdrPlayerOutput {
  private readonly display = matchMedia('(dynamic-range: high)')
  private readonly surfaces = new CanvasSurfacePool({ extendedRange: true, budget: editorResourceBudget })
  private readonly renderer = new CanvasRenderer(this.surfaces)
  private readonly composite = document.createElement('canvas')
  private context?: CanvasRenderingContext2D
  private device?: PresentationDevice
  private output?: PresentationContext
  private storage?: ResourceReservation
  private pending?: AbortController
  private enabled = false
  private failed = false

  /** Borrow both canvases. Presentation follows the SDR canvas's backing size. */
  constructor(private readonly displayCanvas: HTMLCanvasElement, private readonly sdrCanvas: HTMLCanvasElement,
    private readonly invalidate: () => void, enabled: boolean) {
    this.composite.width = this.composite.height = 1
    this.displayCanvas.width = this.displayCanvas.height = 1
    this.display.addEventListener('change', this.sync)
    this.setEnabled(enabled)
  }

  /** Permit automatic HDR on an eligible display, or restore SDR immediately. */
  setEnabled(enabled: boolean): void {
    if (this.enabled === enabled) return
    this.enabled = enabled
    this.sync()
  }

  /** Draw the current frame through the standard compositor with float16
   * scratch surfaces. Returns false when the caller should draw SDR instead. */
  present(draw: (renderer: CanvasRenderer, target: CanvasRenderingContext2D) => void): boolean {
    if (!this.device || !this.output || !this.context) return false
    const { width, height } = this.sdrCanvas
    try {
      if (this.composite.width !== width || this.composite.height !== height || !this.storage) {
        const limit = this.device.limits.maxTextureDimension2D
        if (width < 1 || height < 1 || width > limit || height > limit) throw new Error('HDR canvas dimensions exceed GPU limits.')
        // One float16 compositor plus a conservative three-WebGPU-buffer estimate.
        const bytes = width * height * 32
        if (!this.storage) {
          this.storage = editorResourceBudget.reserve('gpu', bytes) ?? undefined
          this.storage?.commit()
        }
        if (!this.storage?.resize(bytes)) throw new Error('HDR canvas exceeds the managed resource budget.')
        this.composite.width = this.displayCanvas.width = width
        this.composite.height = this.displayCanvas.height = height
      }
      draw(this.renderer, this.context)
      this.device.queue.copyExternalImageToTexture({ source: this.composite },
        { texture: this.output.getCurrentTexture(), colorSpace: 'srgb', premultipliedAlpha: true }, { width, height })
      return true
    } catch {
      this.fail()
      return false
    }
  }

  /** Stop hotplug observation, stale initialization and owned GPU work. */
  dispose(): void {
    this.enabled = false
    this.display.removeEventListener('change', this.sync)
    this.release()
    this.surfaces.dispose()
  }

  /** Negotiate HDR only while enabled and the current display reports headroom. */
  private sync = (): void => {
    if (!this.enabled || !this.display.matches) {
      this.release()
      this.invalidate()
    } else if (!this.device && !this.pending && !this.failed) {
      const controller = new AbortController()
      this.pending = controller
      void this.initialize(controller)
    }
  }

  /** Request a device without allowing async completion to publish after release. */
  private async initialize(controller: AbortController): Promise<void> {
    let device: PresentationDevice | undefined
    let output: PresentationContext | undefined
    try {
      const usage = (globalThis as typeof globalThis & {
        GPUTextureUsage?: { COPY_DST: number; RENDER_ATTACHMENT: number }
      }).GPUTextureUsage
      if (!usage) throw new Error('WebGPU is unavailable.')
      this.context ??= createExtendedCanvasContext(this.composite)
      const adapter = await (navigator as PresentationNavigator).gpu?.requestAdapter()
      if (!adapter || controller.signal.aborted) return
      device = await adapter.requestDevice()
      if (controller.signal.aborted) return
      output = this.displayCanvas.getContext('webgpu') as PresentationContext | null ?? undefined
      if (!output?.getConfiguration) throw new Error('HDR canvas configuration is unavailable.')
      device.pushErrorScope('validation')
      try {
        output.configure({ device, format: 'rgba16float', usage: usage.COPY_DST | usage.RENDER_ATTACHMENT,
          colorSpace: 'srgb', alphaMode: 'premultiplied', toneMapping: { mode: 'extended' } })
      } finally {
        const error = await device.popErrorScope()
        if (error) throw new Error(error.message)
      }
      if (controller.signal.aborted) return
      if (output.getConfiguration()?.toneMapping?.mode !== 'extended') throw new Error('The browser declined HDR output.')
      this.device = device
      this.output = output
      device.addEventListener('uncapturederror', this.fail)
      const activeDevice = device
      void activeDevice.lost.then(() => { if (this.device === activeDevice) this.fail() })
      this.invalidate()
    } catch {
      if (!controller.signal.aborted) this.fail()
    } finally {
      if (this.pending === controller) this.pending = undefined
      if (device && this.device !== device) {
        // A new setup may already own this same canvas after a display switch.
        if (output?.getConfiguration?.()?.device === device) output.unconfigure()
        device.destroy()
      }
    }
  }

  /** Reject subsequent HDR frames after a platform/transfer error. */
  private fail = (): void => {
    this.failed = true
    this.release()
    this.invalidate()
  }

  /** Return allocated backing stores and prevent pending setup from publishing. */
  private release(): void {
    this.pending?.abort()
    this.pending = undefined
    const device = this.device
    this.device = undefined
    device?.removeEventListener('uncapturederror', this.fail)
    this.output?.unconfigure()
    this.output = undefined
    device?.destroy()
    this.composite.width = this.composite.height = 1
    this.displayCanvas.width = this.displayCanvas.height = 1
    this.surfaces.clearIdle()
    this.storage?.release()
    this.storage = undefined
  }
}
