import { editorResourceBudget } from '@/lib/resources/budget'
import { ResidentResourceCache } from '@/lib/resources/residency'
import type { FluidPlaybackClip, FluidPlaybackFrame } from '@/lib/simulation/fluid/FluidPlaybackClip'
import { buildFluidSurface, type FluidSurfaceGeometry } from '@/lib/simulation/fluid/surface/FluidSurfaceGeometry'
import { FLUID_SURFACE_PEAK_BYTES } from '@/lib/simulation/fluid/surface/FluidSurfaceLimits'
import type { FluidSurfaceSettings } from '@/lib/simulation/fluid/surface/FluidSurfaceSettings'
import type { Vec2 } from '@/lib/geometry/CoordinateSystem'

const owner = new ResidentResourceCache<FluidSurfaceGeometry>({
  category: 'derived', label: 'Metaball frame', maxBytes: 64 * 1024 ** 2, maxEntries: 24,
  budget: editorResourceBudget, dispose: () => undefined,
})
const clipIds = new WeakMap<FluidPlaybackClip, number>()
let nextClipId = 0

/** Derive a shape for a held physical sample. A cache key scopes it to the
 * exact decoded clip, sample and requested visual quality. The owner retains
 * only contour/triangle geometry and its budget charge. It holds no source
 * lease and never queues work in or calls the fluid solver. */
export function paintFluidSurface(canvas: CanvasRenderingContext2D, clip: FluidPlaybackClip, frame: FluidPlaybackFrame,
  originPx: Vec2, settings: FluidSurfaceSettings, finalOutput: boolean): void {
  let id = clipIds.get(clip)
  if (id === undefined) { id = ++nextClipId; clipIds.set(clip, id) }
  const { radiusPx, threshold } = settings
  const cellPx = finalOutput ? settings.finalCellPx : settings.viewportCellPx
  const key = JSON.stringify([id, frame.timeMs, originPx.x, originPx.y, radiusPx, threshold, cellPx])
  const existing = owner.acquire(key)
  if (existing) {
    try { paintRings(canvas, existing.value.rings) } finally { existing.release() }
    return
  }
  const ticket = owner.reserve(FLUID_SURFACE_PEAK_BYTES)
  try {
    const { pixelsPerMeter, spacingM } = clip.header
    const surface = buildFluidSurface(frame.positionsM, { pixelsPerMeter, spacingM, originPx }, { radiusPx, threshold, cellPx })
    const retainedBytes = surface.rings.reduce((bytes, ring) => bytes + ring.length * 64 + 64,
      surface.positionsPx.byteLength + surface.indices.byteLength + 256)
    const lease = owner.admit(key, surface, retainedBytes, ticket)
    try { paintRings(canvas, lease.value.rings) } finally { lease.release() }
  } finally { if (ticket.state === 'reserved') ticket.release() }
}

/** One fill operation preserves even-odd holes and avoids alpha seams between
 * the equivalent triangulated faces. A zero-region sample issues no paint. */
function paintRings(canvas: CanvasRenderingContext2D, rings: readonly (readonly Vec2[])[]): void {
  if (!rings.length) return
  canvas.beginPath()
  for (const ring of rings) {
    const first = ring[0]
    canvas.moveTo(first.x, first.y)
    for (let index = 1; index < ring.length; index++) canvas.lineTo(ring[index].x, ring[index].y)
    canvas.closePath()
  }
  canvas.fill('evenodd')
}
