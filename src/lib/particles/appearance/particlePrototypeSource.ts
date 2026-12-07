import { ShapeToPathConverter } from '../../geometry/ShapeToPathConverter'
import type { PathDefinition } from '../../geometry/PathCommand'
import { strokeType } from '../../paint/paintSource'
import { bezierPathToPathDefinition } from '../../path/bezierToPathDefinition'
import { splineToPathDefinition } from '../../spline/splineToPath'
import type { Layer } from '../../types'
import { buildEffectsFilter } from '../../types/effects'

const MAX_VECTOR_COMMANDS = 4096

/** Use self-contained vector artwork. The prototype uses intrinsic geometry/paint even when
 * hidden in the scene. It cannot borrow the source's scene transform, effects, or compositor. */
export function isParticleVectorPrototypeLayer(layer: Layer): boolean {
  const isVector = (layer.type === 'shape' && !!layer.size)
    || (layer.type === 'path' && layer.pathRole !== 'motion' && !!layer.path)
    || (layer.type === 'spline' && !!layer.spline)
  if (!isVector || layer.internalGrid || layer.masks?.length || layer.effectsChain?.some(effect => effect.enabled)
    || buildEffectsFilter(layer.effects) !== 'none' || layer.motionBlur?.enabled || layer.surfaceInk2d
    || (layer.blendMode && layer.blendMode !== 'source-over')) return false
  if (Object.keys(layer.splinePaintOverrides?.objects ?? {}).length || Object.values(layer.spline?.subShapes ?? {}).some(object => object.paint)) return false
  const fill = layer.style?.fill, stroke = layer.style?.stroke, mode = strokeType(stroke)
  if (fill && fill.type !== 'none' && fill.type !== 'solid') return false
  if (mode !== 'none' && (mode !== 'solid' || stroke?.trim || (stroke?.alignment && stroke.alignment !== 'center'))) return false
  return fill?.type === 'solid' || (mode === 'solid' && (stroke?.width ?? 0) > 0)
}

/** Select the canonical converters on an evaluated vector layer. Reject oversized paths
 * before the normalized Canvas path is built. Open spline contours contribute stroke only. */
export function particleVectorPaths(layer: Layer): { path: PathDefinition; fillPath: PathDefinition | undefined } {
  if (!isParticleVectorPrototypeLayer(layer)) throw new Error('Choose a shape, visual path, or spline with solid fill or center stroke.')
  let path: PathDefinition
  if (layer.type === 'shape' && layer.size) {
    const kind = layer.shapeKind ?? layer.shape ?? 'rect', radius = layer.style?.cornerRadius ?? 0
    const count = ShapeToPathConverter.estimateCommandCount(kind, layer.size, layer.shapeParams, radius)
    assertCommandLimit(count)
    path = ShapeToPathConverter.convert(kind, layer.size, layer.shapeParams, radius)
  } else if (layer.type === 'path' && layer.path) {
    assertCommandLimit(layer.path.anchors.length + (layer.path.closed ? 2 : 0))
    path = bezierPathToPathDefinition(layer.path)
  } else if (layer.spline) {
    const count = Object.values(layer.spline.contours).reduce((sum, contour) => sum + contour.segmentIds.length + 2, 0)
    assertCommandLimit(count)
    path = splineToPathDefinition(layer.spline)
  } else throw new Error('Particle prototype vector geometry is missing.')
  assertCommandLimit(path.commands.length)
  const fillPath = path.closed && layer.style?.fill?.type === 'solid'
    ? (layer.spline ? splineToPathDefinition(layer.spline, { closedOnly: true }) : path)
    : undefined
  return { path, fillPath }
}

/** An empty or oversized source is an explicit authoring/output error. */
function assertCommandLimit(count: number): void {
  if (!Number.isSafeInteger(count) || count < 2 || count > MAX_VECTOR_COMMANDS) {
    throw new Error(`Particle prototype requires 2–${MAX_VECTOR_COMMANDS} vector path commands.`)
  }
}
