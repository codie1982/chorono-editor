import { uvTileOrigin } from '../uv/uvTiles'
import { clipTextureRect, overlapsTextureScreen, texturePatchUv, textureScreenBounds, textureTriangleBasis,
  type ScreenBounds, type SurfaceCorners, type TextureSurfaceVertex } from './textureSurfaceProjection'
import type { SurfaceTextureStroke } from './textureLayerSource'
import { visitTextureStrokeDabs } from './textureStrokeDabs'

/** Accumulate a screen-diameter brush into one UV tile. Candidate texel
 * bounds are cropped by the projected dab before sampling. Every texel
 * projects back to screen with clip W, preserving the footprint's shape
 * on tilted or perspective surfaces. Overlapping charts contribute once per
 * dab through a maximum coverage reduction. The caller owns stroke opacity. */
export function rasterTextureSurfaceStroke(stroke: SurfaceTextureStroke, tile: number, width: number, height: number,
  coverage: Float32Array, charge: (work: number) => void): ScreenBounds | undefined {
  const [u0, v0] = uvTileOrigin(tile)
  const tileBounds = [u0, v0, u0 + 1, v0 + 1] satisfies ScreenBounds
  const radius = stroke.diameter / 2, radiusSq = radius * radius, hardSq = radiusSq * stroke.hardness ** 2
  const targets = stroke.patches.flatMap(patch => {
    const uv = texturePatchUv(patch)
    const fromUv = textureTriangleBasis(uv, 1e-14)
    if (!fromUv || !overlapsTextureScreen(tileBounds, textureScreenBounds(uv))) return []
    const screen: SurfaceCorners<[number, number]> = [[patch[0][2], patch[0][3]], [patch[1][2], patch[1][3]], [patch[2][2], patch[2][3]]]
    const fromScreen = textureTriangleBasis(screen)
    return fromScreen ? [{ patch, fromUv, fromScreen, screen, bounds: textureScreenBounds(screen) }] : []
  })
  if (!targets.length) return undefined
  const stamp = new Float32Array(width * height), touched: number[] = []
  let minX = width, maxX = -1, minY = height, maxY = -1
  visitTextureStrokeDabs(stroke, ([cx, cy, pressure]) => {
    charge(1 + targets.length)
    if (!pressure) return
    const dab: ScreenBounds = [cx - radius, cy - radius, cx + radius, cy + radius]
    for (const { patch, screen, bounds, fromScreen, fromUv } of targets) {
      if (!overlapsTextureScreen(dab, bounds)) continue
      const cropped = clipTextureRect(screen, dab)
      if (cropped.length < 3) continue
      const [uMin, vMin, uMax, vMax] = textureScreenBounds(cropped.map(([x, y]) => inversePatch(patch, fromScreen(x, y))))
      const x0 = Math.max(0, Math.ceil((uMin - u0) * width - .5)), x1 = Math.min(width - 1, Math.floor((uMax - u0) * width - .5))
      const y0 = Math.max(0, Math.ceil((1 - vMax + v0) * height - .5)), y1 = Math.min(height - 1, Math.floor((1 - vMin + v0) * height - .5))
      if (x0 > x1 || y0 > y1) continue
      charge((x1 - x0 + 1) * (y1 - y0 + 1))
      const [a, b, c] = patch
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const [i, j, k] = fromUv(u0 + (x + .5) / width, v0 + 1 - (y + .5) / height)
        if (i < -1e-8 || j < -1e-8 || k < -1e-8) continue
        const wa = i * a[4], wb = j * b[4], wc = k * c[4], w = wa + wb + wc
        const dx = (wa * a[2] + wb * b[2] + wc * c[2]) / w - cx, dy = (wa * a[3] + wb * b[3] + wc * c[3]) / w - cy
        const distanceSq = dx * dx + dy * dy
        if (distanceSq >= radiusSq) continue
        const strength = distanceSq <= hardSq ? 1 : (1 - Math.sqrt(distanceSq) / radius) / (1 - stroke.hardness)
        const index = y * width + x
        if (!stamp[index]) touched.push(index)
        stamp[index] = Math.max(stamp[index], strength)
        minX = Math.min(minX, x); maxX = Math.max(maxX, x)
        minY = Math.min(minY, y); maxY = Math.max(maxY, y)
      }
    }
    for (const index of touched) {
      coverage[index] += (1 - coverage[index]) * stamp[index] * stroke.flow * pressure
      stamp[index] = 0
    }
    touched.length = 0
  })
  return maxX >= minX && maxY >= minY ? [minX, minY, maxX, maxY] : undefined
}

/** Perspective-correct UV evaluation at a clipped screen point. */
function inversePatch([a, b, c]: SurfaceCorners<TextureSurfaceVertex>, [i, j, k]: readonly [number, number, number]): [number, number] {
  const wa = i / a[4], wb = j / b[4], wc = k / c[4], w = wa + wb + wc
  return [(a[0] * wa + b[0] * wb + c[0] * wc) / w, (a[1] * wa + b[1] * wb + c[1] * wc) / w]
}
