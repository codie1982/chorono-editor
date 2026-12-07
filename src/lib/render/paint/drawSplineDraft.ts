import { parseAnimatableColor } from '../../color/ColorValue'
import { DEFAULT_TRANSFORM } from '../../defaults'
import { getLayerValue, type OverrideMap } from '../../evaluator'
import type { Matrix2D } from '../../geometry/Matrix2D'
import { buildPathOnCanvas, type PathDefinition } from '../../geometry/PathCommand'
import { computePathBounds } from '../../geometry/computePathBounds'
import { transformPathDefinition } from '../../geometry/transformPathDefinition'
import type { AssetElementMap } from '../../asset/visual/AssetElementMap'
import { strokeType } from '../../paint/paintSource'
import { getStringParamBinding, type ParamValueMap } from '../../runtime/paramResolver'
import { defaultSplineStyle } from '../../spline/paint/defaultSplineStyle'
import type { Layer } from '../../types'
import { resolveRenderColor } from '../materializeOverrides'
import { drawPathFill } from './drawPathFill'
import { drawSplineStroke } from './drawSplineStroke'

const newSplinePaint: Layer = { id: '', name: '', type: 'spline', transform: DEFAULT_TRANSFORM, opacity: 1, style: defaultSplineStyle() }
const noOverrides: OverrideMap = new Map()

/** sRGB luminance of an opaque color or a color composited over a known background. */
function luminance(color: { r: number; g: number; b: number; a: number }, background = color): number {
  const alpha = color.a / 255
  const source = [color.r, color.g, color.b], behind = [background.r, background.g, background.b]
  return [.2126, .7152, .0722].reduce((sum, weight, i) => {
    const channel = (source[i] * alpha + behind[i] * (1 - alpha)) / 255
    return sum + weight * (channel <= .04045 ? channel / 12.92 : ((channel + .055) / 1.055) ** 2.4)
  }, 0)
}

/** Borrow native fill/stroke paint for a transient composition-pixel path.
 * An append target paints in its existing local coordinates. No source,
 * selection, image resources or scene render state are acquired or mutated.
 * A contrast guide is an editor-only mark, separate from the authored paint. */
export function drawSplineDraft(ctx: CanvasRenderingContext2D, worldPath: PathDefinition, options: {
  layer?: Layer; world?: Matrix2D; zoom: number; background: string
  overrides?: OverrideMap; paramValues?: ParamValueMap; assets: AssetElementMap
}): void {
  const { layer = newSplinePaint, zoom, background, overrides = noOverrides, paramValues, assets } = options
  const world = options.world && Math.abs(options.world.determinant()) >= 1e-9 ? options.world : undefined
  const localPath = world ? transformPathDefinition(worldPath, world.invert()) : worldPath
  const stroke = layer.style?.stroke, type = stroke && strokeType(stroke)
  const width = getLayerValue(overrides, layer.id, 'style.stroke.width', stroke?.width ?? 0)
  const opacity = getLayerValue(overrides, layer.id, 'opacity', layer.opacity)
  const strokeOpacity = getLayerValue(overrides, layer.id, 'style.stroke.opacity', stroke?.opacity ?? 100) / 100
  const color = (paramValues && getStringParamBinding(layer, 'style.stroke.color', paramValues))
    ?? resolveRenderColor(overrides, layer.id, 'style.stroke.color', stroke?.color ?? '#000000')
  const rgba = parseAnimatableColor(color), bg = parseAnimatableColor(background)
  const backgroundLight = bg ? luminance(bg) : 1
  const strokeLight = rgba && bg ? luminance({ ...rgba, a: rgba.a * strokeOpacity * opacity }, bg) : null
  const lowContrast = type === 'solid' && strokeLight !== null &&
    (Math.max(strokeLight, backgroundLight) + .05) / (Math.min(strokeLight, backgroundLight) + .05) < 3
  const guide = !stroke || type === 'none' || width <= 0 || strokeOpacity <= 0 || opacity <= 0 || lowContrast
  const box = computePathBounds(localPath)
  const fillRule = layer.spline?.fillRule ?? 'nonzero'
  ctx.save()
  try {
    if (world) ctx.transform(world.a, world.b, world.c, world.d, world.e, world.f)
    ctx.globalAlpha = opacity
    if (localPath.closed) {
      buildPathOnCanvas(ctx, localPath)
      drawPathFill(ctx, layer, overrides, box, assets, paramValues, fillRule)
    }
    if (guide) {
      ctx.save()
      ctx.globalAlpha = 1
      ctx.strokeStyle = backgroundLight < .3 ? '#FFFFFF' : '#0F172A'
      ctx.lineWidth = (stroke && type !== 'none' ? width : 0) + 2 / zoom
      ctx.lineJoin = 'round'; ctx.lineCap = 'round'
      buildPathOnCanvas(ctx, localPath)
      ctx.stroke()
      ctx.restore()
    }
    drawSplineStroke(ctx, layer, overrides, box, localPath, assets, () => color, { closed: localPath.closed, fillRule })
  } finally { ctx.restore() }
}
