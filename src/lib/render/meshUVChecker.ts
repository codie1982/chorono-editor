import type { Mesh2DGeometry } from '../types/mesh2d'
import { drawCanonicalMeshTexture } from './mesh2dRenderer'

const checkers = new WeakMap<Document, HTMLCanvasElement>()

/** Paint a selected mesh's diagnostic UV pattern through its evaluated
 * triangles. One tiny immutable source is borrowed per editor document.
 * The pattern is never stored as an asset or used for preview/export. */
export function drawMeshUVChecker(ctx: CanvasRenderingContext2D, geometry: Mesh2DGeometry,
  positions: ArrayLike<number>): void {
  const document = ctx.canvas?.ownerDocument
  if (!document) return
  let checker = checkers.get(document)
  if (!checker) {
    checker = document.createElement('canvas')
    checker.width = 64
    checker.height = 64
    const brush = checker.getContext('2d')
    if (!brush) return
    for (let row = 0; row < 8; row++) {
      for (let column = 0; column < 8; column++) {
        brush.fillStyle = (row + column) % 2 === 0 ? '#e2e8f0' : '#475569'
        brush.fillRect(column * 8, row * 8, 8, 8)
      }
    }
    // Asymmetric marks make axis flips and rotation visible.
    brush.fillStyle = '#0284c7'
    brush.fillRect(0, 0, 16, 3)
    brush.fillStyle = '#eab308'
    brush.fillRect(0, 0, 3, 16)
    checkers.set(document, checker)
  }
  ctx.save()
  try {
    ctx.globalAlpha = 1
    ctx.globalCompositeOperation = 'source-over'
    ctx.filter = 'none'
    drawCanonicalMeshTexture(ctx, geometry, positions, checker, geometry.textureWrap === 'repeat')
  } finally { ctx.restore() }
}
