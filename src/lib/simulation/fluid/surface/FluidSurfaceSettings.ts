/** Visual Metaball settings in composition pixels. They are layer-owned and
 * can change without replacing the immutable physical Liquid generation. */
export interface FluidSurfaceSettings {
  readonly schemaVersion: 1
  readonly enabled: boolean
  readonly radiusPx: number
  readonly threshold: number
  readonly viewportCellPx: number
  readonly finalCellPx: number
}

/** Use the physical rest spacing as a starting scale for the editable visual
 * kernel and sample quality. A newly baked Liquid still draws particles. */
export function defaultFluidSurfaceSettings(spacingPx: number): FluidSurfaceSettings {
  const radiusPx = Math.min(256, Math.max(1, spacingPx * 2))
  return { schemaVersion: 1, enabled: false, radiusPx, threshold: .12,
    viewportCellPx: Math.min(8, Math.max(1, radiusPx / 8)), finalCellPx: Math.min(4, Math.max(.5, radiusPx / 16)) }
}

/** Validate persisted rendering controls before building a bounded grid.
 * Actual geometry extent and work are checked for each physical sample. */
export function assertFluidSurfaceSettings(value: FluidSurfaceSettings): void {
  if (!value || value.schemaVersion !== 1 || typeof value.enabled !== 'boolean' || !range(value.radiusPx, 1, 256)
    || !range(value.threshold, .002, 4) || !range(value.viewportCellPx, .5, 64) || !range(value.finalCellPx, .5, 64)) {
    throw new RangeError('Invalid Metaball visual radius, threshold, or cell size.')
  }
}

function range(value: number, min: number, max: number): boolean {
  return Number.isFinite(value) && value >= min && value <= max
}
