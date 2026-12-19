import type { TextStyle } from '../types/text'

type Placement = Pick<TextStyle, 'fontSize' | 'letterSpacing' | 'lineHeight' | 'textAlign' | 'direction' | 'underline'>
interface TextRun { text: string; x: number; y: number }
interface Underline { x: number; y: number; width: number; height: number }

/** Place resolved display text in local pixels, relative to the layer origin
 * and Canvas's top baseline. Horizontal lines retain native kerning unless
 * manually spaced. Vertical columns run right-to-left with upright glyphs.
 * The caller supplies widths for the exact font used by Canvas. */
export function layoutTextRuns(display: string, style: Placement, measureWidth: (text: string) => number) {
  const { fontSize, letterSpacing = 0, lineHeight = 1.2, textAlign, direction, underline } = style
  const runs: TextRun[] = [], underlines: Underline[] = []
  const lines = display.split('\n'), advance = fontSize * lineHeight, thickness = Math.max(1, fontSize / 15)
  const vertical = direction === 'vertical'
  lines.forEach((line, index) => {
    if (vertical) {
      const x = (lines.length - index - 1) * advance, chars = Array.from(line)
      chars.forEach((text, row) => runs.push({ text, x: x + fontSize / 2, y: row * (fontSize + letterSpacing) }))
      if (underline) underlines.push({ x, y: 0, width: thickness, height: chars.length * (fontSize + letterSpacing) })
      return
    }
    const chars = letterSpacing ? Array.from(line) : [line]
    const widths = chars.map(measureWidth)
    const width = widths.reduce((sum, value) => sum + value, 0) + Math.max(0, chars.length - 1) * letterSpacing
    let x = textAlign === 'center' ? -width / 2 : textAlign === 'right' ? -width : 0
    const y = index * advance
    if (underline) underlines.push({ x, y: y + fontSize * 1.05, width, height: thickness })
    chars.forEach((text, i) => {
      runs.push({ text, x, y })
      x += widths[i] + letterSpacing
    })
  })
  const align: 'left' | 'center' = vertical ? 'center' : 'left'
  return { runs, underlines, align }
}
