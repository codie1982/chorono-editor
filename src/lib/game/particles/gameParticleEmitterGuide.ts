import type { Vec2 } from '../../geometry/CoordinateSystem'
import { Matrix2D } from '../../geometry/Matrix2D'
import { resolveLayerWorldMatrix } from '../../geometry/resolveLayerWorldMatrix'
import { resolveEmissionGeometry, type SourceLayerContext } from '../../particles/runtime/EmissionGeometry'
import type { ParticleEmitterData } from '../../particles/types'
import { evaluateSceneFrame } from '../../runtime/evaluateSceneFrame'
import type { ChronoScene } from '../../types'

/** Detached guide geometry in Actor-local design pixels with the composition
 * center at (0,0). The Game Scene host applies its Actor and viewport matrices. */
export interface GameParticleEmitterGuide {
  readonly origin: Vec2
  readonly vertices: readonly Vec2[]
  readonly closed: boolean
  readonly direction?: readonly [Vec2, Vec2]
}

const outlineSamples = 32

/** A four-corner rectangle centered in emitter-local coordinates. The shared
 * analytical spawner consumes full width and height for rectangle sources. */
function rectangle(halfWidth: number, halfHeight: number): readonly Vec2[] {
  return [{ x: -halfWidth, y: -halfHeight }, { x: halfWidth, y: -halfHeight },
    { x: halfWidth, y: halfHeight }, { x: -halfWidth, y: halfHeight }]
}

/** Derive a bounded guide from the same local defaults as the analytical
 * emitter. Reference geometry uses the shared spawner resolver. A Path has a
 * sampled polyline. A source-layer rectangle is mapped from its four corners. */
function outline(data: ParticleEmitterData, sourceContext: SourceLayerContext): Pick<GameParticleEmitterGuide, 'vertices' | 'closed'> {
  const emitter = data.emitter
  const area = emitter.area
  switch (emitter.shape) {
    case 'point': return { vertices: [], closed: false }
    case 'rectangle': return { vertices: rectangle(Math.abs(area?.width ?? 100) / 2, Math.abs(area?.height ?? 100) / 2), closed: true }
    case 'circle': {
      const radius = Math.abs(area?.radius ?? 50)
      const vertices = Array.from({ length: outlineSamples }, (_, index) => {
        const angle = 2 * Math.PI * index / outlineSamples
        return { x: radius * Math.cos(angle), y: radius * Math.sin(angle) }
      })
      return { vertices, closed: true }
    }
    case 'line': return { vertices: [area?.lineStart ?? { x: -50, y: 0 }, area?.lineEnd ?? { x: 50, y: 0 }], closed: false }
    case 'path': {
      const sample = resolveEmissionGeometry(sourceContext, emitter)
      const vertices = sample ? Array.from({ length: outlineSamples + 1 }, (_, index) => sample(index / outlineSamples, 0)) : []
      return { vertices, closed: false }
    }
    case 'sourceLayer': {
      // Sampling the interior corners yields the same outline even when the
      // saved emitter uses perimeter emission rather than an interior fill.
      const sample = resolveEmissionGeometry(sourceContext, { ...emitter, area: { ...area, emitFromEdge: false } })
      const vertices = sample ? [sample(0, 0), sample(1, 0), sample(1, 1), sample(0, 1)] : []
      return { vertices, closed: true }
    }
  }
}

/** Check a mapped point so malformed legacy geometry cannot leak NaN into the
 * Scene overlay. Invalid guides do not change the source or renderer. */
function finitePoint(point: Vec2): boolean {
  return Number.isFinite(point.x) && Number.isFinite(point.y)
}

/** Evaluate one analytical guide using the 2D renderer's layer transformation
 * order, parents, anchors and composition loop. The optional direction connects
 * the emission origin to the mean authored position offset at end of life. It
 * is a design-pixel displacement. The guide never samples particle instances. */
export function gameParticleEmitterGuide(scene: ChronoScene, emitterLayerId: string, timeMs = 0): GameParticleEmitterGuide | undefined {
  const layer = scene.layers.find(layer => layer.id === emitterLayerId)
  const data = layer?.particleEmitter
  if (!layer || layer.type !== 'particleEmitter' || !data || data.mode !== 'simple') return undefined
  if (scene.composition.depth25d?.enabled && scene.composition.depth25d.schemaVersion === 2) return undefined
  const { width, height, durationMs } = scene.composition
  if (![width, height].every(value => Number.isFinite(value) && value > 0)) return undefined
  const elapsed = Number.isFinite(timeMs) ? Math.max(0, timeMs) : 0
  const time = durationMs > 0 ? elapsed % durationMs : elapsed
  const { overrides } = evaluateSceneFrame(scene, time)
  const layerMatrix = resolveLayerWorldMatrix(layer, scene, time, overrides)
  const matrix = Matrix2D.translation(-width / 2, -height / 2).multiply(layerMatrix)
  const origin = matrix.applyToPoint({ x: 0, y: 0 })
  if (!finitePoint(origin)) return undefined
  const guide = outline(data, { allLayers: scene.layers, particleLayerX: layer.transform.x, particleLayerY: layer.transform.y,
    particleLayerId: layer.id, scene, timeMs: time, overrides })
  const vertices = guide.vertices.map(point => matrix.applyToPoint(point))
  const offset = data.animation.positionOffset
  const drift = offset && { x: offset.x.min / 2 + offset.x.max / 2, y: offset.y.min / 2 + offset.y.max / 2 }
  const tip = drift && (drift.x || drift.y) ? matrix.applyToPoint(drift) : undefined
  return { origin, vertices: vertices.every(finitePoint) ? vertices : [], closed: guide.closed,
    ...(tip && finitePoint(tip) && { direction: [origin, tip] }) }
}
