import type { TextureStroke, TextureStrokePoint } from './textureLayerSource'

/** Visit the first point and subsequent regularly spaced dabs in original
 * texel distance or viewport CSS pixels for a surface stroke. Spacing never drops below half a unit. Linear segments with
 * zero length update pressure but consume no distance; end points off the
 * spacing grid do not emit a second dab. Pointer event rate is immaterial
 * for the same piecewise-linear path and pressure field. */
export function visitTextureStrokeDabs(stroke: TextureStroke, visit: (point: TextureStrokePoint) => void): void {
  const [width, height] = stroke.projection === 'surface' ? [1, 1] : stroke.resolution
  const step = Math.max(.5, stroke.diameter * stroke.spacing)
  const gamma = stroke.pressureGamma ?? 1
  const stamp = ([u, v, pressure]: TextureStrokePoint) => visit([u, v, pressure ** gamma])
  let remaining = step
  let previous = stroke.points[0]
  stamp(previous)
  for (const point of stroke.points.slice(1)) {
    const du = point[0] - previous[0], dv = point[1] - previous[1]
    const length = Math.hypot(du * width, dv * height)
    if (length > 0) {
      // Clamp at the segment end within texel roundoff so splitting a
      // straight segment at a dab cannot move it to the next event.
      const tolerance = 1e-9
      for (; remaining <= length + tolerance; remaining += step) {
        const t = Math.min(1, remaining / length)
        stamp([previous[0] + du * t, previous[1] + dv * t, previous[2] + (point[2] - previous[2]) * t])
      }
      remaining -= length
    }
    previous = point
  }
}
