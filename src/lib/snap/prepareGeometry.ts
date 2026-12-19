import type { Layer } from '../types'
import type { Matrix2D } from '../geometry/Matrix2D'
import type { PathDefinition } from '../geometry/PathCommand'
import { transformPathDefinition } from '../geometry/transformPathDefinition'
import { ShapeToPathConverter } from '../geometry/ShapeToPathConverter'
import { followPathGeometry } from '../path/followPathSource'
import type { GeometrySource } from './geometryTargets'
import type { SnapRect, Vec2 } from './SnapCandidate'
import type { ViewportHelper } from '../geometry/guides/ViewportMeasurement'
import { helperVertices } from '../geometry/guides/helperHandles'

/** Split at moves, never connecting separate contours. Finite closing edges are
 * explicit. Sources with more than 512 commands fall back to bounds and pivot. */
function pathSources(path: PathDefinition, matrix: Matrix2D, base: GeometrySource) {
  if (path.commands.length > 512) return [base]
  const rows: GeometrySource[] = []
  let segments: Vec2[][] = [], current: Vec2 | undefined, start: Vec2 | undefined
  const flush = (closed: boolean) => {
    if (segments.length) rows.push({ ...(rows.length ? { id: base.id } : base), closed, segments })
    segments = []
  }
  for (const c of transformPathDefinition(path, matrix).commands) {
    if (c.type === 'M') { flush(false); current = start = { x: c.x, y: c.y }; continue }
    if (!current || !start) continue
    if (c.type === 'Z') {
      if (current.x !== start.x || current.y !== start.y) segments.push([current, start])
      flush(true); current = start; continue
    }
    const end = { x: c.x, y: c.y }
    segments.push([current, ...(c.type === 'L' ? [] : [{ x: c.x1, y: c.y1 }]), ...(c.type === 'C' ? [{ x: c.x2, y: c.y2 }] : []), end])
    current = end
  }
  flush(false)
  return rows.length ? rows : [base]
}

/** Use the same local geometry as Follow Path and shape drawing. All returned
 * controls are in composition pixels. True circles keep analytic contacts
 * under similarity transforms; anisotropic ellipses retain their cubic outline. */
export function layerGeometry(layer: Layer, matrix: Matrix2D, bounds: SnapRect): GeometrySource[] {
  const { anchorX: x, anchorY: y } = layer.transform
  const base = { id: layer.id, bounds, pivot: matrix.applyToPoint({ x, y }) }
  if (Math.abs(matrix.determinant()) < 1e-9) return [base]
  if (layer.type === 'shape' && layer.size) {
    const kind = layer.shapeKind ?? layer.shape ?? 'rect'
    const { width, height } = layer.size
    const sx = Math.hypot(matrix.a, matrix.b), sy = Math.hypot(matrix.c, matrix.d)
    if ((kind === 'circle' || kind === 'ellipse' && width === height) && Math.abs(sx - sy) < 1e-8 &&
        Math.abs(matrix.a * matrix.c + matrix.b * matrix.d) < 1e-8) {
      return [{ ...base, circle: { center: matrix.applyToPoint({ x: width / 2, y: height / 2 }), radius: sx * Math.min(width, height) / 2 } }]
    }
    const args = [kind, layer.size, layer.shapeParams, layer.style?.cornerRadius] as const
    if (ShapeToPathConverter.estimateCommandCount(...args) <= 512) return pathSources(ShapeToPathConverter.convert(...args), matrix, base)
    return [base]
  }
  const path = followPathGeometry(layer)
  return path ? pathSources(path, matrix, base) : [base]
}

/** Keep legacy radius/diameter point-only behavior. Hidden helpers and
 * non-geometric physics fields never enter dynamic construction queries. */
export function helperGeometry(helpers: readonly ViewportHelper[]): GeometrySource[] {
  return helpers.flatMap<GeometrySource>(row => {
    const { hidden, id, kind, points: [a, b], linePurpose, locked } = row
    if (hidden) return []
    const base = { id, helper: true, locked }
    if (kind === 'circle') return [{ ...base, circle: { center: a, radius: Math.hypot(a.x - b.x, a.y - b.y) } }]
    if (kind === 'guideLine' && linePurpose !== 'measurement' || kind === 'distance' && linePurpose && linePurpose !== 'measurement')
      return [{ ...base, segments: [[a, b]] }]
    if (kind === 'triangle' || kind === 'polygon') {
      const vertices = helperVertices(row)
      return [{ ...base, closed:true, segments:vertices.map((p, i) => [p, vertices[(i+1) % vertices.length]]) }]
    }
    if (kind === 'box') {
      const c = { x: b.x, y: a.y }, d = { x: a.x, y: b.y }
      return [{ ...base, bounds: { x:a.x,y:a.y,width:b.x-a.x,height:b.y-a.y }, closed: true,
        segments: [[a, c], [c, b], [b, d], [d, a]] }]
    }
    return []
  })
}
