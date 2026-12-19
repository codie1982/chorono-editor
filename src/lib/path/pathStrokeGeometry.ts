import type { PathStrokeDefinition } from '../types'
import type { PathDefinition } from '../geometry/PathCommand'
import { M, Z } from '../geometry/PathCommand'
import { ShapeToPathConverter } from '../geometry/ShapeToPathConverter'
import { SvgPathParser } from '../svg/SvgPathParser'

const parser = new SvgPathParser()
const cache = new WeakMap<PathStrokeDefinition, PathDefinition | undefined>()

/** Borrow the complete layer-local centerline, independent of trim, opacity,
 * glow and stroke width. Immutable scene snapshots own the cache lifetime.
 * Empty, malformed and move-only SVG drafts have no selectable geometry.
 * Rectangles start top left. The four-cubic ellipse approximation starts at
 * the rightmost point and runs clockwise, matching Canvas arc/ellipse phase.
 */
export function pathStrokeGeometry(data: PathStrokeDefinition): PathDefinition | undefined {
  if (cache.has(data)) return cache.get(data)
  const path = buildGeometry(data)
  cache.set(data, path)
  return path
}

/** Normalize one immutable Path Stroke definition in local pixels. */
function buildGeometry(data: PathStrokeDefinition): PathDefinition | undefined {
  if (data.shapeType === 'custom') {
    const commands = parser.parseComplete(data.customPath ?? '')
    if (!commands?.some(c => c.type !== 'M' && c.type !== 'Z')) return
    return { commands, closed: commands.at(-1)?.type === 'Z' }
  }
  const rect = data.shapeType === 'rect'
  const width = Math.max(rect ? 1 : 2, data.width ?? 100)
  const height = data.shapeType === 'circle' ? width : Math.max(rect ? 1 : 2, data.height ?? 100)
  if (!Number.isFinite(width) || !Number.isFinite(height)) return
  if (rect) return ShapeToPathConverter.convert('rect', { width, height })
  if (data.shapeType !== 'circle' && data.shapeType !== 'ellipse') return
  const { commands } = ShapeToPathConverter.convert('ellipse', { width, height })
  // The shape converter starts at the left. Rotate the four cubic segments by two.
  return { commands: [M(width, height / 2), ...commands.slice(3, 5), ...commands.slice(1, 3), Z()], closed: true }
}
