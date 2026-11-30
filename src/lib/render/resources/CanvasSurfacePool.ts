import { createOffscreen } from '../OffscreenCanvasCache'
import { editorResourceBudget, type ResourceAllocator, type ResourceReservation } from '@/lib/resources/budget'
import { createExtendedCanvasContext } from '../color/ExtendedCanvas'

/** Read-only counters for this pool's pixel reservations. */
export interface CanvasSurfacePoolSnapshot {
  maxBytes: number
  residentBytes: number
  activeBytes: number
  idleBytes: number
  peakResidentBytes: number
  activeSurfaces: number
  idleSurfaces: number
  allocations: number
  reuses: number
  evictions: number
  budgetDenials: number
}

/** A borrowed surface. Do not resize or retain it after the idempotent release. */
export interface CanvasSurfaceLease {
  readonly canvas: HTMLCanvasElement
  readonly context: CanvasRenderingContext2D
  release(): void
}

/** Minimal dependency for render consumers; implementations own allocation and cleanup. */
export interface CanvasSurfaceProvider {
  acquire(width: number, height: number): CanvasSurfaceLease
}

export interface CanvasSurfacePoolOptions {
  /** Shared retained + active pixel estimate. Defaults to 128 MiB. */
  maxBytes?: number
  /** Request float16 scratch surfaces for an extended-range compositor. */
  extendedRange?: boolean
  /** Idle surfaces expire without driving a render loop. Defaults to 2 seconds. */
  maxIdleMs?: number
  /** Synchronous allocator; injection permits platform-independent lifecycle tests. */
  createCanvas?: (width: number, height: number) => HTMLCanvasElement
  /** Optional coordinated admission. Composition supplies one shared ledger;
   * standalone/test instances keep their existing local limit when omitted. */
  budget?: ResourceAllocator
}

interface Surface {
  canvas: HTMLCanvasElement
  context: CanvasRenderingContext2D
  width: number
  height: number
  bytes: number
  releasedAt: number
  reservation?: ResourceReservation
}

/**
 * Owns temporary Canvas2D surfaces, distinct from versioned content caches.
 *
 * An active lease is never reused/evicted. Exact-size idle surfaces are preferred;
 * otherwise the oldest idle canvas is reset/resized instead of retaining every
 * animated ROI size. Idle stores are evicted under pressure and expired by
 * one idle timer. Admission occurs before allocation; an unsatisfied request
 * throws RangeError rather than silently dropping pixels or exceeding budget.
 *
 * Every reuse resets canvas.width, including pixels, clipping, saved states and
 * origin-clean state. Resetting only drawing properties would leak clip/taint
 * between unrelated layers. Browser backing-store allocation/RSS is outside
 * these estimated counters; canvas object reuse is not a zero-allocation claim.
 * With an injected shared allocator, pending/active surfaces are protected and
 * idle surfaces become globally reclaimable. Native storage is shrunk before
 * its charge is released. Standalone instances preserve the local-only contract.
 *
 * Native EventTarget exposes allocation, eviction, budgetexceeded and dispose
 * lifecycle events. Consumers read getSnapshot(); per-frame reuse emits no event.
 */
export class CanvasSurfacePool extends EventTarget implements CanvasSurfaceProvider {
  private readonly maxBytes: number
  private readonly maxIdleMs: number
  private readonly createCanvas: NonNullable<CanvasSurfacePoolOptions['createCanvas']>
  private readonly budget?: ResourceAllocator
  private readonly extendedRange: boolean
  private readonly idle = new Map<HTMLCanvasElement, Surface>()
  private readonly active = new Set<Surface>()
  private residentBytes = 0
  private peakResidentBytes = 0
  private allocations = 0
  private reuses = 0
  private evictions = 0
  private budgetDenials = 0
  private cleanupTimer?: ReturnType<typeof setTimeout>
  private disposed = false

  /** Configures this pool only; no canvas, renderer or scene is created here. */
  constructor(options: CanvasSurfacePoolOptions = {}) {
    super()
    this.maxBytes = options.maxBytes ?? 128 * 1024 * 1024
    this.maxIdleMs = options.maxIdleMs ?? 2000
    if (!Number.isSafeInteger(this.maxBytes) || this.maxBytes < 0
      || !Number.isSafeInteger(this.maxIdleMs) || this.maxIdleMs < 0 || this.maxIdleMs > 2_147_483_647) {
      throw new RangeError('Canvas surface budget and idle duration must be non-negative safe integers; idle duration cannot exceed the timer range.')
    }
    this.createCanvas = options.createCanvas ?? ((width, height) => createOffscreen(width, height))
    this.budget = options.budget
    this.extendedRange = options.extendedRange ?? false
  }

  /**
   * Borrows a transparent, default-state surface in backing pixels.
   * Dimensions must be positive safe integers. Release in finally, including
   * when drawing fails. Throws before allocation if active reservations prevent
   * admission; idle entries can be discarded to admit a different size.
   */
  acquire(width: number, height: number): CanvasSurfaceLease {
    if (this.disposed) throw new Error('Canvas surface pool is disposed.')
    const bytes = width * height * (this.extendedRange ? 8 : 4)
    if (![width, height, bytes].every(Number.isSafeInteger) || width <= 0 || height <= 0) {
      throw new RangeError('Canvas surface dimensions must be positive safe integers.')
    }
    this.expireIdle()
    let allocated = false
    let surface: Surface | undefined
    const entries = this.idle.values()
    let next = entries.next()
    while (!next.done) {
      const item = next.value
      if (item.width === width && item.height === height) { surface = item; break }
      next = entries.next()
    }
    if (surface) {
      surface.reservation?.protect()
      this.idle.delete(surface.canvas)
      try {
        surface.canvas.width = width
        if (this.disposed) throw new Error('Canvas surface pool is disposed.')
      } catch (error) {
        this.destroy(surface)
        throw error
      }
      this.reuses++
    } else if (this.idle.size > 0) {
      surface = this.resizeIdle(width, height, bytes)
    } else {
      this.admit(bytes)
      const reservation = this.reserveShared(bytes)
      this.residentBytes += bytes
      this.peakResidentBytes = Math.max(this.peakResidentBytes, this.residentBytes)
      let canvas: HTMLCanvasElement | undefined
      try {
        canvas = this.createCanvas(width, height)
        const context = this.extendedRange ? createExtendedCanvasContext(canvas) : canvas.getContext('2d')
        if (!context) throw new Error('Failed to acquire a scratch Canvas2D context.')
        if (this.disposed) throw new Error('Canvas surface pool is disposed.')
        surface = { canvas, context, width, height, bytes, releasedAt: 0, reservation }
        reservation?.commit()
      } catch (error) {
        this.residentBytes -= bytes
        if (canvas) canvas.width = canvas.height = 0
        reservation?.release()
        throw error
      }
      this.allocations++
      allocated = true
    }
    const borrowed = surface
    this.active.add(borrowed)
    if (allocated) this.dispatchEvent(new Event('allocation'))
    let released = false
    const lease: CanvasSurfaceLease = {
      canvas: borrowed.canvas,
      context: borrowed.context,
      release: () => {
        if (released) return
        released = true
        this.release(borrowed)
      },
    }
    return lease
  }

  /** Returns a detached estimate; active and idle reservations sum to resident. */
  getSnapshot(): CanvasSurfacePoolSnapshot {
    let activeBytes = 0
    this.active.forEach(surface => { activeBytes += surface.bytes })
    return {
      maxBytes: this.maxBytes, residentBytes: this.residentBytes, activeBytes,
      idleBytes: this.residentBytes - activeBytes, peakResidentBytes: this.peakResidentBytes,
      activeSurfaces: this.active.size, idleSurfaces: this.idle.size,
      allocations: this.allocations, reuses: this.reuses,
      evictions: this.evictions, budgetDenials: this.budgetDenials,
    }
  }

  /** Recycles one exclusively idle canvas when animated ROI dimensions change.
   * Reject impossible active working sets before touching useful idle entries.
   * Old backing pixels are released BEFORE reserving/resizing, so sizes do not
   * accumulate as a per-frame cache. Resizing still reallocates native backing;
   * reuse counts canvas identities, never promises zero physical allocations. */
  private resizeIdle(width: number, height: number, bytes: number): Surface {
    let activeBytes = 0
    this.active.forEach(surface => { activeBytes += surface.bytes })
    if (activeBytes + bytes > this.maxBytes) this.admit(bytes)
    const surface = this.idle.values().next().value as Surface
    surface.reservation?.protect()
    this.idle.delete(surface.canvas)
    let localBytes = surface.bytes
    try {
      surface.canvas.width = surface.canvas.height = 0
      this.residentBytes -= localBytes; localBytes = 0
      this.admit(bytes)
      if (surface.reservation && !surface.reservation.resize(bytes)) this.rejectShared(bytes)
      if (this.disposed) throw new Error('Canvas surface pool is disposed.')
      this.residentBytes += bytes; localBytes = bytes
      this.peakResidentBytes = Math.max(this.peakResidentBytes, this.residentBytes)
      Object.assign(surface, { width, height, bytes })
      surface.canvas.width = width; surface.canvas.height = height
      if (this.disposed) throw new Error('Canvas surface pool is disposed.')
    } catch (error) {
      surface.canvas.width = surface.canvas.height = 0
      this.residentBytes -= localBytes; surface.reservation?.release(); this.evictions++
      this.dispatchEvent(new Event('eviction'))
      throw error
    }
    this.reuses++
    return surface
  }

  /** Shrinks idle backing stores immediately. Currently borrowed surfaces stay valid. */
  clearIdle(): void {
    if (this.cleanupTimer !== undefined) clearTimeout(this.cleanupTimer)
    this.cleanupTimer = undefined
    this.idle.forEach((surface, canvas) => {
      this.idle.delete(canvas)
      this.destroy(surface)
    })
  }

  /** Stops new borrows; active leases are destroyed when their owners release them. */
  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    this.clearIdle()
    this.dispatchEvent(new Event('dispose'))
  }

  /** Makes room using idle LRU entries only; an impossible request preserves them. */
  private admit(bytes: number): void {
    let activeBytes = 0
    this.active.forEach(surface => { activeBytes += surface.bytes })
    if (activeBytes + bytes <= this.maxBytes) {
      while (this.residentBytes + bytes > this.maxBytes && this.idle.size > 0) {
        const oldest = this.idle.values().next().value as Surface
        this.idle.delete(oldest.canvas)
        this.destroy(oldest)
      }
      if (this.residentBytes + bytes <= this.maxBytes) return
    }
    this.budgetDenials++
    this.dispatchEvent(new Event('budgetexceeded'))
    throw new RangeError(`Scratch canvas budget exceeded: ${bytes} bytes requested; ${this.maxBytes - this.residentBytes} available.`)
  }

  /** Reserve before native allocation. A reentrant dispose cannot revive this
   * owner after another idle resource's eviction event shuts it down. */
  private reserveShared(bytes: number): ResourceReservation | undefined {
    const reservation = this.budget?.reserve('scratch', bytes)
    if (this.budget && !reservation) this.rejectShared(bytes)
    if (this.disposed) { reservation?.release(); throw new Error('Canvas surface pool is disposed.') }
    return reservation ?? undefined
  }

  /** Preserve the provider's explicit failure contract on shared pressure. */
  private rejectShared(bytes: number): never {
    this.budgetDenials++; this.dispatchEvent(new Event('budgetexceeded'))
    throw new RangeError(`Shared resource budget exceeded: ${bytes} scratch bytes requested.`)
  }

  /** Returns a lease to warm storage unless disposed, resized or retention is disabled. */
  private release(surface: Surface): void {
    this.active.delete(surface)
    if (this.disposed || this.maxIdleMs === 0
      || surface.canvas.width !== surface.width || surface.canvas.height !== surface.height) {
      this.destroy(surface)
      return
    }
    surface.releasedAt = Date.now()
    this.idle.set(surface.canvas, surface)
    surface.reservation?.allowReclaim(() => {
      if (this.idle.get(surface.canvas) !== surface) return
      this.idle.delete(surface.canvas); this.destroy(surface)
    })
    this.scheduleCleanup()
  }

  /** Destroys expired idle entries without affecting an active render/export. */
  private expireIdle(): void {
    const cutoff = Date.now() - this.maxIdleMs
    this.idle.forEach((surface, canvas) => {
      if (surface.releasedAt > cutoff) return
      this.idle.delete(canvas)
      this.destroy(surface)
    })
  }

  /** Keeps a single wakeup; repeated frame releases do not create an idle RAF loop. */
  private scheduleCleanup(): void {
    if (this.cleanupTimer !== undefined || this.idle.size === 0) return
    const oldest = this.idle.values().next().value as Surface
    const delay = Math.max(0, oldest.releasedAt + this.maxIdleMs - Date.now())
    this.cleanupTimer = setTimeout(() => {
      this.cleanupTimer = undefined
      this.expireIdle()
      this.scheduleCleanup()
    }, delay)
    this.cleanupTimer.unref?.()
  }

  /** Releases estimated bytes and shrinks the underlying bitmap; RSS may fall later. */
  private destroy(surface: Surface): void {
    surface.canvas.width = surface.canvas.height = 0
    this.residentBytes -= surface.bytes
    surface.reservation?.release()
    this.evictions++
    this.dispatchEvent(new Event('eviction'))
  }
}

/** Shared host/effect/mask scratch budget; excludes main/GPU canvases and process/heap RAM. */
export const renderSurfacePool = new CanvasSurfacePool({ budget: editorResourceBudget })
