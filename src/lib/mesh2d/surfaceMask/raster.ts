import type { SurfaceMaskClip, SurfaceStamp } from './types'

type Checkpoint = { index: number; values: Float32Array; times: Float32Array }

/** Sample a coverage clip in either direction. The raster keeps one mutable
 * state and at most three CPU checkpoints. Checkpoints belong to this playback
 * only and never enter the project, Undo or the simulation backend. */
export class SurfaceMaskRaster {
  readonly size: number
  private state: Checkpoint
  private readonly checkpoints = new Map<number, Checkpoint>()

  constructor(private readonly clip: SurfaceMaskClip) {
    this.size = clip.recipe.resolution
    this.state = this.blank()
  }

  /** Fill an optional caller-owned RGBA buffer with white/alpha-mask pixels.
   * Earlier seeks can never see future stamps. Bound opacity decays with the
   * chosen half-life; zero half-life retains coverage indefinitely. */
  sample(timeMs: number, pixels = new Uint8ClampedArray(this.size ** 2 * 4)): Uint8ClampedArray {
    if (!Number.isFinite(timeMs)) throw new Error('Surface mask time must be finite.')
    const { rule } = this.clip.recipe, stamps = this.clip.stamps
    if (pixels.length !== this.size ** 2 * 4) throw new Error('Invalid surface mask raster target.')
    const end = this.upperBound(timeMs)
    if (rule === 'follow') {
      this.state.values.fill(0)
      this.state.times.fill(0)
      if (end > 0 && timeMs <= this.clip.recipe.endMs) this.deposit(stamps[end - 1])
    } else {
      if (end < this.state.index) {
        const nearest = Array.from(this.checkpoints.keys()).filter(index => index <= end).sort((a, b) => b - a)[0]
        const saved = this.checkpoints.get(nearest)
        this.state = saved ? this.copy(saved) : this.blank()
      }
      while (this.state.index < end) {
        this.deposit(stamps[this.state.index++])
        if (this.state.index % 256 === 0 && !this.checkpoints.has(this.state.index)) {
          this.checkpoints.set(this.state.index, this.copy(this.state))
          if (this.checkpoints.size > 3) this.checkpoints.delete(this.checkpoints.keys().next().value!)
        }
      }
    }
    const localMs = timeMs - this.clip.recipe.startMs
    for (let i = 0, j = 0; i < this.state.values.length; i++, j += 4) {
      pixels[j] = pixels[j + 1] = pixels[j + 2] = 255
      pixels[j + 3] = 255 * this.decay(this.state.values[i], localMs - this.state.times[i])
    }
    return pixels
  }

  private upperBound(timeMs: number): number {
    const stamps = this.clip.stamps
    let start = 0, end = stamps.length
    while (start < end) {
      const mid = (start + end) >>> 1
      if (stamps[mid].timeMs <= timeMs) start = mid + 1
      else end = mid
    }
    return start
  }

  private blank(): Checkpoint {
    return { index: 0, values: new Float32Array(this.size ** 2), times: new Float32Array(this.size ** 2) }
  }

  private copy(state: Checkpoint): Checkpoint {
    return { index: state.index, values: state.values.slice(), times: state.times.slice() }
  }

  private decay(value: number, elapsed: number): number {
    const halfLife = this.clip.recipe.dryHalfLifeMs
    return value && halfLife ? value * 2 ** (-Math.max(0, elapsed) / halfLife) : value
  }

  /** Invert the UV ellipse basis at pixel centers. Coverage uses bounded
   * source-over accumulation, and feathering falls to zero at its radius. */
  private deposit(s: SurfaceStamp): void {
    const n = this.size, det = s.ux * s.vy - s.uy * s.vx
    if (Math.abs(det) < 1e-12 || !s.strength) return
    const rx = Math.abs(s.ux) + Math.abs(s.vx), ry = Math.abs(s.uy) + Math.abs(s.vy)
    const left = Math.max(0, Math.floor((s.u - rx) * n)), right = Math.min(n - 1, Math.ceil((s.u + rx) * n))
    const top = Math.max(0, Math.floor((s.v - ry) * n)), bottom = Math.min(n - 1, Math.ceil((s.v + ry) * n))
    const time = s.timeMs - this.clip.recipe.startMs
    for (let y = top; y <= bottom; y++) for (let x = left; x <= right; x++) {
      const u = (x + .5) / n - s.u, v = (y + .5) / n - s.v
      const distance = Math.hypot((u * s.vy - v * s.vx) / det, (v * s.ux - u * s.uy) / det)
      if (distance >= 1) continue
      const strength = s.strength * Math.min(1, (1 - distance) * 4), index = y * n + x
      const before = this.decay(this.state.values[index], time - this.state.times[index])
      this.state.values[index] = before + (1 - before) * strength
      this.state.times[index] = time
    }
  }
}
