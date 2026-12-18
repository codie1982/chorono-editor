import { CanvasSurfacePool, type CanvasSurfaceProvider, type CanvasSurfaceLease } from '../../render/resources/CanvasSurfacePool'
import type { OutputScope } from '../resources'

/** The canvas is borrowed only during this synchronous notification. */
export type FrameReceipt = (number: number, timeMs: number, canvas: HTMLCanvasElement) => void

/** One mutable slot per output job. The working and optional resized surface
 * remain pinned through the sink acknowledgement. Reusing a surface resets
 * its pixel and clipping state. The caller disposes the slot after settlement. */
export class SequenceFrameBuffer implements CanvasSurfaceProvider {
  private readonly pool: CanvasSurfacePool
  private readonly held: CanvasSurfaceLease[] = []
  private busy = false

  constructor(private readonly scope: OutputScope, private readonly receive?: FrameReceipt) {
    this.pool = new CanvasSurfacePool({ budget: scope.budget, maxBytes: 256 * 1024 ** 2 })
  }

  /** Borrow working/output pixels, retained by the slot until delivery settles. */
  acquire(width: number, height: number) {
    if (!this.busy || this.held.length >= 2) throw new Error('No available frame surface.')
    const lease = this.pool.acquire(width, height)
    this.held.push(lease)
    return { canvas: lease.canvas, context: lease.context, release() { /* slot owns both leases */ } }
  }

  /** Await rendering and consumption in a short-lived child scope. Report
   * one-based frame numbers and global timeline milliseconds on failure. */
  async deliver(index: number, timeMs: number, work: (frame: OutputScope) => Promise<void>, signal?: AbortSignal) {
    if (this.busy) throw new Error('Frame delivery is still pending.')
    this.scope.check(signal)
    const frame = this.scope.child()
    this.busy = true
    try {
      await work(frame)
      this.scope.check(signal)
      const last = this.held.at(-1)
      if (last) this.receive?.(index + 1, timeMs, last.canvas)
    } catch (error) {
      this.scope.check(signal)
      const message = error instanceof Error ? error.message : String(error)
      throw new Error(`Frame ${index + 1} at ${timeMs.toFixed(2)} ms · ${message}`, { cause: error })
    } finally {
      frame.dispose()
      for (const surface of this.held.splice(0)) surface.release()
      this.busy = false
    }
  }

  /** Close the job pool, including idle reservations and its expiry timer. */
  dispose() { this.pool.dispose() }
}
