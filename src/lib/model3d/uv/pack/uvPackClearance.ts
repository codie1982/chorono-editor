import type { UvPoint } from '../modelUvChannels'

export interface UvPackMipSettings {
  readonly filter: 'bilinear' | 'trilinear'
  readonly level: number
  /** Upper bound on the sampling radius in texels at the sampled mip. */
  readonly footprintScale: number
}

export interface UvPackMipReport extends UvPackMipSettings {
  readonly sampledLevel: number
  readonly dimensions: UvPoint
  readonly requiredGap: number
  readonly requiredBorder: number
}

export interface UvPackClearance {
  readonly gap: number
  readonly border: number
  readonly mip?: UvPackMipReport
}

export const MAX_UV_PACK_MIP = 15
export const MAX_UV_PACK_FOOTPRINT_SCALE = 16

/** Convert a square filter footprint into conservative base-texel clearances
 * for an already validated target resolution. The Euclidean island gap fits
 * an enclosing disk around each footprint. Axis-aligned borders use its
 * largest axis extent. Both include half a base texel of edge uncertainty.
 * Trilinear budgets for the next coarser level when present. This geometric
 * estimate is independent of mip generation and renderer sampler state. */
export function uvPackClearance(resolution: UvPoint, gap: number, border: number, settings?: UvPackMipSettings): UvPackClearance {
  if (!settings) return { gap, border }
  const { filter, level, footprintScale } = settings
  if ((filter !== 'bilinear' && filter !== 'trilinear') || !Number.isInteger(level) || level < 0 || level > MAX_UV_PACK_MIP
    || !Number.isFinite(footprintScale) || footprintScale < 1 || footprintScale > MAX_UV_PACK_FOOTPRINT_SCALE) {
    throw new Error('Choose a supported filter, a mip level from 0 to 15 and a footprint scale from 1 to 16.')
  }
  const [w, h] = resolution
  const sampledLevel = Math.min(Math.floor(Math.log2(Math.max(w, h))), level + Number(filter === 'trilinear'))
  const divisor = 2 ** sampledLevel
  const dimensions = [Math.max(1, Math.floor(w / divisor)), Math.max(1, Math.floor(h / divisor))] as const
  const x = w / dimensions[0] * footprintScale + .5, y = h / dimensions[1] * footprintScale + .5
  const requiredGap = 2 * Math.ceil(Math.hypot(x, y)), requiredBorder = Math.ceil(Math.max(x, y))
  return {
    gap: Math.max(gap, requiredGap),
    border: Math.max(border, requiredBorder),
    mip: { ...settings, sampledLevel, dimensions, requiredGap, requiredBorder },
  }
}
