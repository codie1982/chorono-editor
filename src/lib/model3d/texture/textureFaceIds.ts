import type { UvPoint } from '../uv/modelUvChannels'
import type { TextureLayer } from './textureLayerSource'

/** Exact evaluated triangles in the assignment's U-right/V-up channel.
 * Native polygon IDs repeat across their render triangles. */
export interface TextureFaceIdTriangle {
  readonly id: string
  readonly uv: readonly [UvPoint, UvPoint, UvPoint]
}

export interface TextureFaceIdDomain {
  readonly topology: string
  readonly triangles: readonly TextureFaceIdTriangle[]
}

/** Borrowed geometry reader for one render sample. Revision includes UV and
 * slot membership. Topology excludes UV positions so masks follow UV edits. */
export interface TextureFaceIdSource {
  readonly key: string
  readonly topology: string
  read(): TextureFaceIdDomain
}

/** Avoid scanning geometry when ordinary paint, groups and anchors suffice. */
export function usesTextureFaceIds(layers?: readonly TextureLayer[]): boolean {
  return layers?.some(layer => layer.mask?.source.kind === 'faceIds') ?? false
}
