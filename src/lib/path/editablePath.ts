import type { BezierPath, Layer, PathStrokeDefinition } from '../types'
import { pathToSvgString } from '../geometry/PathCommand'
import { commandsToBezierPath } from '../svg/SvgLayerFactory'
import { SvgPathParser } from '../svg/SvgPathParser'
import { bezierPathToPathDefinition } from './bezierToPathDefinition'

export const EDITABLE_PATH_HELP = 'Edit the SVG directly. Point editing requires one valid contour without arc commands.'

const parser = new SvgPathParser()
// An open SVG has no slot for handles outside the first and last segment.
// Retain pending handles and Pen linkage while this immutable record lives.
// All drawn segments are fully represented in the SVG, including after reload.
const penViews = new WeakMap<PathStrokeDefinition, { svg: string; path?: BezierPath }>()

/** Read a single editable contour in layer-local pixels. Reject any source
 * requiring a lossy merge, partial parse or elliptical-arc approximation.
 * An explicit return to the start before Z contributes the incoming handle of
 * the first anchor. Exact equality keeps nearby, distinct endpoints separate. */
function parseContour(svg: string): BezierPath | undefined {
  if (!svg.trim()) return { anchors: [], closed: false }
  if (/[aA]/.test(svg)) return undefined
  const commands = parser.parseComplete(svg)
  if (!commands || commands.some((command, index) =>
    (command.type === 'M' && index !== 0) || (command.type === 'Z' && index !== commands.length - 1))) return undefined
  const path = commandsToBezierPath(commands)
  const { anchors } = path
  if (path.closed) {
    if (anchors.length < 2) return undefined
    const first = anchors[0], last = anchors[anchors.length - 1]
    if (anchors.length > 2 && first.x === last.x && first.y === last.y) {
      if (last.inX !== undefined && last.inY !== undefined) {
        first.inX = last.inX
        first.inY = last.inY
      }
      anchors.pop()
    }
  }
  return path
}

/** Return a borrowed, immutable Pen view. Initial empty custom paths can
 * accept their first point. Unsupported SVG remains available for text edits. */
export function getEditablePath(layer: Layer): BezierPath | undefined {
  if (layer.type === 'path') return layer.path
  const source = layer.pathStroke?.path
  if (layer.type !== 'pathStroke' || source?.shapeType !== 'custom') return undefined
  const svg = source.customPath ?? ''
  const cached = penViews.get(source)
  if (cached?.svg === svg) return cached.path
  const path = parseContour(svg)
  penViews.set(source, { svg, path })
  return path
}

/** Native paths expose handles in select mode too. A Custom stroke stays an
 * ordinary selectable layer until the Pen is active. Edit instances via their
 * source to avoid overwriting shared geometry. */
export function canEditPathPoints(layer: Layer, penActive: boolean): boolean {
  return !layer.instanceOf && !layer.locked && !layer.frozen && !layer.hidden &&
    (penActive || layer.type === 'path') && !!getEditablePath(layer)
}

/** Apply a Pen edit without converting the layer, re-centering the pivot or
 * touching style, trim or animation references. SVG commands use absolute local
 * coordinates. A rejected source stays intact even for stale editing callers. */
export function withEditedPath(layer: Layer, path: BezierPath): Layer {
  if (layer.type === 'path') return { ...layer, path }
  if (!layer.pathStroke || !getEditablePath(layer)) return layer
  const customPath = pathToSvgString(bezierPathToPathDefinition(path, 2))
  const source = { ...layer.pathStroke.path, customPath }
  penViews.set(source, { svg: customPath, path })
  return { ...layer, pathStroke: { ...layer.pathStroke, path: source } }
}
