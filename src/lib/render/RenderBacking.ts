/** Full-composition target. Geometry stays in logical composition pixels;
 * the drawable surface and raster-effect kernels use backing pixels. */
export interface RenderBacking {
  readonly width: number
  readonly height: number
  readonly scaleX: number
  readonly scaleY: number
}
