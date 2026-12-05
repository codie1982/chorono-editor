import { computePathBounds } from '../../geometry/computePathBounds'
import { pathToSvgString } from '../../geometry/PathCommand'
import { getLayerValue } from '../../evaluator'
import { particleVectorPaths } from '../../particles/appearance/particlePrototypeSource'
import type { ParticleAppearancePrototype } from '../../particles/types'
import { activeStrokeDash } from '../../paint/strokeStyle'
import { strokeType } from '../../paint/paintSource'
import { getStringParamBinding } from '../../runtime/paramResolver'
import type { Layer } from '../../types'
import { resolveRenderColor } from '../materializeOverrides'
import type { RenderContext } from '../RenderContext'

/** Called with particle position, rotation, life scale and opacity already installed. */
export type PaintParticlePrototype = (radius: number) => void

/** Prepare one primitive substitute per emitter render call. The evaluated vector is intrinsic
 * art: scene transforms and visibility do not apply to individual particles. Preserved color
 * and source alpha multiply the emitter/particle opacity. Images borrow a decoded asset only
 * for this call. Both fit the intrinsic bounding-box diagonal inside the particle base diameter
 * in local composition pixels and retain aspect ratio. Invalid sources explicitly fail. */
export function prepareParticlePrototype(ctx: RenderContext, emitter: Layer, prototype?: ParticleAppearancePrototype): PaintParticlePrototype | undefined {
  if (!prototype || prototype.kind === 'primitive') return undefined
  if (prototype.kind === 'image') {
    const id = prototype.assetId, asset = ctx.scene.assets.find(entry => entry.id === id)
    if (!asset || asset.type !== 'image') throw new Error(`Particle image prototype "${id}" is missing or unsupported.`)
    const image = ctx.assets.get(id)
    if (!image || !('naturalWidth' in image) || !image.complete || !image.naturalWidth || !image.naturalHeight) {
      throw new Error(`Particle image prototype "${asset.name}" is not ready.`)
    }
    const diagonal = Math.hypot(image.naturalWidth, image.naturalHeight)
    const width = image.naturalWidth / diagonal, height = image.naturalHeight / diagonal
    return radius => { if (radius > 0) ctx.canvas.drawImage(image, -width * radius, -height * radius, 2 * width * radius, 2 * height * radius) }
  }
  const id = prototype.layerId
  const layer = ctx.layerIndex?.get(id) ?? ctx.scene.layers.find(candidate => candidate.id === id)
  if (!layer || layer.id === emitter.id) throw new Error(`Particle scene prototype "${id}" is missing or refers to its emitter.`)
  return prepareVectorPaint(ctx, layer)
}

/** Build borrowed-path paint once. A conservative center-stroke envelope includes miter/square-cap
 * extension. Keeps open/closed spline semantics, the Canvas winding rule, and material opacity. */
function prepareVectorPaint(ctx: RenderContext, layer: Layer): PaintParticlePrototype {
  const { path, fillPath } = particleVectorPaths(layer)
  const canvas = ctx.canvas, opacity = getLayerValue(ctx.overrides, layer.id, 'opacity', layer.opacity)
  const fill = layer.style?.fill, stroke = layer.style?.stroke
  const value = (property: string, fallback: number) => getLayerValue(ctx.overrides, layer.id, property, fallback)
  const color = (property: string, fallback: string) => getStringParamBinding(layer, property, ctx.paramValues)
    ?? resolveRenderColor(ctx.overrides, layer.id, property, fallback)
  const strokeWidth = stroke && strokeType(stroke) === 'solid' ? Math.max(0, value('style.stroke.width', stroke.width)) : 0
  if (!fillPath && !strokeWidth) throw new Error('Particle vector prototype has no drawable fill or stroke.')
  const fillInk = fillPath ? new Path2D(pathToSvgString(fillPath)) : undefined
  const strokeInk = strokeWidth ? new Path2D(pathToSvgString(path)) : undefined
  const fillColor = color('style.fill.color', fill?.color ?? (layer.type === 'shape' ? '#000000' : '#3B82F6'))
  const strokeColor = color('style.stroke.color', stroke?.color ?? '#FFFFFF')
  const fillAlpha = value('style.fill.opacity', fill?.opacity ?? 100) / 100
  const strokeAlpha = value('style.stroke.opacity', stroke?.opacity ?? 100) / 100
  const fillRule = layer.spline?.fillRule ?? 'nonzero'
  const lineCap = stroke?.lineCap ?? 'butt', lineJoin = stroke?.lineJoin ?? 'miter', miterLimit = 10
  const dash = activeStrokeDash(stroke)
  const padding = strokeWidth * (lineJoin === 'miter' ? miterLimit : lineCap === 'square' ? Math.SQRT1_2 : .5)
  const bounds = computePathBounds(strokeInk ? path : fillPath!)
  const diagonal = Math.hypot(bounds.width + 2 * padding, bounds.height + 2 * padding)
  if (!Number.isFinite(diagonal) || diagonal <= 0) throw new Error('Particle vector prototype has empty or invalid bounds.')
  const centerX = bounds.x + bounds.width / 2, centerY = bounds.y + bounds.height / 2
  return radius => {
    if (radius <= 0) return
    const scale = 2 * radius / diagonal
    const alpha = canvas.globalAlpha * Math.max(0, Math.min(1, opacity))
    canvas.scale(scale, scale)
    canvas.translate(-centerX, -centerY)
    if (fillInk) {
      canvas.globalAlpha = Math.max(0, Math.min(1, alpha * fillAlpha))
      canvas.fillStyle = fillColor
      canvas.fill(fillInk, fillRule)
    }
    if (strokeInk) {
      canvas.globalAlpha = Math.max(0, Math.min(1, alpha * strokeAlpha))
      canvas.strokeStyle = strokeColor
      canvas.lineWidth = strokeWidth
      canvas.lineCap = lineCap
      canvas.lineJoin = lineJoin
      canvas.miterLimit = miterLimit
      canvas.lineDashOffset = 0
      canvas.setLineDash(dash)
      canvas.stroke(strokeInk)
    }
  }
}
