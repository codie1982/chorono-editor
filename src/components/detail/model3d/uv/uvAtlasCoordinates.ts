import type { UvPoint } from '@/lib/model3d/uv/modelUvChannels'

export const UV_ATLAS_TILE_SIZE = 280

/** Translate source U-right, V-up coordinates into the atlas viewBox. */
export function atlasX(u: number): number { return 20 + u * UV_ATLAS_TILE_SIZE }
export function atlasY(v: number): number { return 300 - v * UV_ATLAS_TILE_SIZE }

/** Map a client-space pointer to source UVs through the SVG transforms. */
export function pointInUvAtlas(inverse: DOMMatrix, clientX: number, clientY: number): UvPoint {
  const point = new DOMPoint(clientX, clientY).matrixTransform(inverse)
  return [(point.x - 20) / UV_ATLAS_TILE_SIZE, (300 - point.y) / UV_ATLAS_TILE_SIZE]
}
