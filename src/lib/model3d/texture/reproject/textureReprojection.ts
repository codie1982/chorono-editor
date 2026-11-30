import type { TextureFaceIdDomain } from '../textureFaceIds'

export const MAX_REPROJECT_EDGE = 512

export type ReprojectPort = 'map' | 'normalMap'

/** Local MikkTSpace frame stream in source draw-corner order. */
export interface ReprojectionTangents {
  readonly tangents: Float32Array
  readonly normals: Float32Array
}

/** Different UV registrations of the same exact slot and evaluated mesh. */
export interface TextureReprojectionSurface {
  readonly source: TextureFaceIdDomain
  readonly target: TextureFaceIdDomain
  readonly sourceKey: string
  readonly sourceBakeKey: string
  readonly targetKey: string
  readonly frames?: {
    readonly source: ReprojectionTangents
    readonly target: ReprojectionTangents
  }
}

export interface ReprojectionMipRequest {
  readonly level: number
  readonly faceIslands: Readonly<Record<string, string>>
}

export interface ReprojectionMipProfile {
  readonly level: number
  readonly sampledLevel: number
  readonly requiredGap: number
  readonly requiredBorder: number
  readonly edgeClearance: number
  readonly minimumGap?: number
}

export interface TextureReprojectionRequest extends TextureReprojectionSurface {
  readonly port: ReprojectPort
  readonly mip?: ReprojectionMipRequest
  readonly width: number
  readonly height: number
  /** Straight top-left RGBA8 for source tile 1001 at the requested size. */
  readonly pixels: Uint8ClampedArray<ArrayBuffer>
}

export interface TextureReprojectionResult {
  readonly pixels: Uint8ClampedArray<ArrayBuffer>
  readonly covered: number
  readonly overlaps: number
  readonly mip?: ReprojectionMipProfile
}
