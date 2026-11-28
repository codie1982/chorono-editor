import type { SurfaceCorners, TextureUvTriangle } from '../textureSurfaceProjection'

export const MAX_BAKE_TARGET_TRIANGLES = 8192
export const MAX_BAKE_SOURCE_TRIANGLES = 50_000
export const MAX_BAKE_PREVIEW_SIDE = 256
export const MAX_BAKE_NORMAL_SIDE = 512
export const MAX_AO_BAKE_SIDE = 256
export const MIN_AO_RADIUS = .001
export const MAX_BAKE_DISTANCE = 1000

export type BakePoint = readonly [number, number, number]

/** Detached triangles in the same evaluated scene space. No geometry handles
 * or packed pixels are authored in the project. Target U/V is tile-global. */
export interface BakeTriangle {
  readonly ordinal: number
  readonly positions: SurfaceCorners<BakePoint>
  readonly normals?: SurfaceCorners<BakePoint>
}

export interface BakeTargetTriangle extends BakeTriangle {
  readonly normals: SurfaceCorners<BakePoint>
  readonly uv: TextureUvTriangle
  readonly tangents?: SurfaceCorners<BakePoint>
  readonly bitangents?: SurfaceCorners<BakePoint>
}

export interface TextureBakeMeshes {
  readonly target: readonly BakeTargetTriangle[]
  readonly source: readonly BakeTriangle[]
  readonly targetKey?: string
}

export type MeshBakeMode = 'normal' | 'ao'

export interface TextureBakePreviewRequest extends TextureBakeMeshes {
  readonly mode?: MeshBakeMode
  readonly aoRadius?: number
  readonly width: number
  readonly height: number
  readonly tile: number
  readonly outward: number
  readonly inward: number
}

export interface BakeHitCounts {
  readonly hit: number
  readonly miss: number
  readonly multiple: number
  readonly uvOverlap: number
}

export interface TextureBakePreview {
  readonly counts: BakeHitCounts
  readonly degenerateFaces: number
  readonly pixels: Uint8ClampedArray<ArrayBuffer>
  readonly aoPixels?: Uint8ClampedArray<ArrayBuffer>
  readonly normalPixels?: Uint8ClampedArray<ArrayBuffer>
}
