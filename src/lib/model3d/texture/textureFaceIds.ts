import type { TextureUvTriangle } from './textureSurfaceProjection'
import type { TextureLayer } from './textureLayerSource'

/** One visible draw triangle and its logical native polygon or imported
 * triangle ID. A native polygon ID can occur on several draw triangles. */
export interface TextureFaceHit {
  readonly id: string
  readonly ordinal: number
}

/** One draw triangle in source order, with a separate logical face identity. */
export interface TextureFaceIdTriangle extends TextureFaceHit {
  readonly uv: TextureUvTriangle
}

export interface TextureFaceIdDomain {
  readonly topology: string
  readonly triangles: readonly TextureFaceIdTriangle[]
  readonly partial?: boolean
}

/** Borrowed geometry reader for one render sample. Revision includes UV and
 * slot membership. Topology excludes UV positions so masks follow UV edits. */
export interface TextureFaceIdSource {
  readonly key: string
  readonly topology: string
  /** View-only guides may request a bounded prefix; masks require the complete domain. */
  read(options?: { allowPartial?: boolean }): TextureFaceIdDomain
}

/** Avoid scanning geometry when ordinary paint, groups and anchors suffice. */
export function usesTextureFaceIds(layers?: readonly TextureLayer[]): boolean {
  return layers?.some(layer => layer.mask?.source.kind === 'faceIds') ?? false
}
