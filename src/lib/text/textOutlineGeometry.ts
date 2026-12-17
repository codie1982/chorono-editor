import type { Font } from 'opentype.js'
import type { TextStyle } from '../types/text'
import type { SplinePathData } from '../types/spline'
import { Matrix2D } from '../geometry/Matrix2D'
import { mergeSplineData } from '../spline/factory/mergeSplineData'
import { computeSplineBounds } from '../spline/geometry/computeSplineBounds'
import { transformSplineData } from '../spline/geometry/transformSplineData'
import { buildSplineData } from '../spline/util/buildSplineData'
import { fontTextToSplineData, validateOutlineInput } from './GlyphOutlineExtractor'
import { layoutTextRuns } from './layoutTextRuns'

/** Canvas TextMetrics from a top-baseline context using the source face.
 * Supply a center anchor for upright vertical characters and left otherwise. */
type MeasureInk = (text: string, align: 'left' | 'center') => Pick<TextMetrics, 'width' |
  'actualBoundingBoxLeft' | 'actualBoundingBoxRight' | 'actualBoundingBoxAscent' | 'actualBoundingBoxDescent'>

/** Fit the exact curve extrema into the visible ink rectangle, including
 * signed overhangs. The bounds come from the native text run, never from
 * its logical advance, line-height box, or world-space selection frame. */
function placeRun(data: SplinePathData, metrics: ReturnType<MeasureInk>, x: number, y: number): SplinePathData {
  const box = computeSplineBounds(data)
  const left = x - metrics.actualBoundingBoxLeft, top = y - metrics.actualBoundingBoxAscent
  const width = metrics.actualBoundingBoxLeft + metrics.actualBoundingBoxRight
  const height = metrics.actualBoundingBoxAscent + metrics.actualBoundingBoxDescent
  if (![left, top, width, height, box.width, box.height].every(Number.isFinite)
    || width <= 0 || height <= 0 || box.width <= 0 || box.height <= 0) {
    throw new Error('Could not measure the displayed text accurately. Choose a different font or size.')
  }
  const matrix = Matrix2D.translation(left, top).multiply(Matrix2D.scale(width / box.width, height / box.height))
    .multiply(Matrix2D.translation(-box.x, -box.y))
  return transformSplineData(data, matrix)
}

/** Build independent, editable glyph contours in layer-local pixels. The
 * entire block shares the 4096 UTF-16 unit / 50000 command limits. Missing
 * glyphs or unavailable ink metrics abort the whole conversion. The font and
 * measurement adapter are borrowed synchronously. No native resources escape.
 * Synthetic italic is approximated with a 12° shear before ink placement. */
export function textOutlineGeometry(font: Font, text: TextStyle, measure: MeasureInk): SplinePathData | null {
  const display = text.uppercase ? text.value.toUpperCase() : text.value
  validateOutlineInput(display, text.fontSize)
  const layout = layoutTextRuns(display, text, run => measure(run, 'left').width)
  const weight = text.fontWeight === 'bold' ? 700 : !text.fontWeight || text.fontWeight === 'normal' ? 400 : Number(text.fontWeight)
  let commands = 0
  const chargeCommands = (count: number) => {
    commands += count
    if (commands > 50000) throw new RangeError('Outline conversion exceeds the 50000-command limit.')
  }
  let outline: SplinePathData | null = null
  for (const run of layout.runs) {
    if (!run.text.trim()) continue
    let data = fontTextToSplineData(font, run.text, text.fontSize, { weight, chargeCommands })
    if (!data) throw new Error('The selected font has no editable outlines for this text.')
    if (text.fontStyle === 'italic') data = transformSplineData(data, Matrix2D.skewX(-12))
    const placed = placeRun(data, measure(run.text, layout.align), run.x, run.y)
    outline = outline ? mergeSplineData(outline, placed) : placed
  }
  for (const { x, y, width, height } of layout.underlines) {
    if (!width || !height) continue
    chargeCommands(5)
    const points = [[x, y], [x + width, y], [x + width, y + height], [x, y + height]]
    const line = buildSplineData({ kind: 'textOutline', name: 'Underline', source: 'convertedText', fillRule: 'nonzero',
      contours: [{ closed: true, anchors: points.map(([x, y]) => ({ x, y, type: 'corner' })) }] })
    outline = outline ? mergeSplineData(outline, line) : line
  }
  return outline
}
