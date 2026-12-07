/** A portable, receiver-owned UV coverage recipe. Times are composition ms.
 * Width and spacing are composition pixels; the raster size is independent. */
export interface SurfaceMaskRecipe {
  sourceId: string
  rule: 'follow' | 'distance' | 'particleProjection' | 'particleHit'
  startMs: number
  endMs: number
  sizePx: number
  spacingPx: number
  aspect?: number
  angleDeg?: number
  offsetX?: number
  offsetY?: number
  strength: number
  dryHalfLifeMs: number
  resolution: 128 | 256 | 512
}

export interface SurfaceMaskLook {
  color: string
  textureAssetId?: string
}

export interface SurfaceMaskBinding {
  version: 1
  enabled: boolean
  recipe: SurfaceMaskRecipe
  look: SurfaceMaskLook
  assetId: string
}

export interface SurfaceStamp {
  timeMs: number
  /** Center and two oriented radius vectors in normalized receiver UVs. */
  u: number
  v: number
  ux: number
  uy: number
  vx: number
  vy: number
  strength: number
}

/** Sparse, solver-free playback stored in one bounded project asset. */
export interface SurfaceMaskClip {
  version: 1
  geometryKey: string
  sourceKey: string
  recipe: SurfaceMaskRecipe
  stamps: readonly SurfaceStamp[]
}
