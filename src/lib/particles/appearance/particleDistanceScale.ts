import type { Vec2 } from '@/lib/types'
import { getLayerValue, type OverrideMap } from '@/lib/evaluator'
import { viewportPointHelper } from '@/lib/geometry/guides/sceneGuideData'
import { resolveLayerWorldMatrix } from '@/lib/geometry/resolveLayerWorldMatrix'
import type { ChronoScene } from '@/lib/types'
import type { LayerLookup } from '@/lib/scene/LayerIndex'
import type { ParticleVector } from '../inspection'
import type { ParticleSimulationSource } from '../simulation/ParticleSimulationSource'
import { defaultParticleParameters } from '../simulation/ParticleParameterSchema'

/**
 * Prepare a draw-only multiplier for one 2D frame. The current target pivot
 * or saved guide is resolved once in composition pixels and converted to SI.
 * Particle positions are borrowed world metres, including baked playback
 * positions. The live target never becomes a dependency of the physics cache.
 * A missing target is diagnostic, so final output cannot silently erase the rule.
 */
export function prepareParticleDistanceScale(source: ParticleSimulationSource, scene: ChronoScene,
  timeMs: number, overrides: OverrideMap, layers?: LayerLookup): ((position: ParticleVector) => number) | undefined {
  const rule = source.asset.topology.nodes.find(node => node.kind === 'output.distanceToPoint')
  if (!rule) return undefined
  const parameters = { ...defaultParticleParameters('output.distanceToPoint', 2), ...source.asset.parameters[rule.id] }
  const target = parameters.targetLayerId
    ? layers?.get(parameters.targetLayerId) ?? scene.layers.find(layer => layer.id === parameters.targetLayerId)
    : undefined
  let point: Readonly<Vec2> | undefined
  if (target?.bone2d?.kind === 'target') {
    const pivot = {
      x: getLayerValue(overrides, target.id, 'transform.anchorX', target.transform.anchorX),
      y: getLayerValue(overrides, target.id, 'transform.anchorY', target.transform.anchorY),
    }
    point = resolveLayerWorldMatrix(target, scene, timeMs, overrides, layers).applyToPoint(pivot)
  } else if (parameters.pointHelperId) {
    point = viewportPointHelper(scene.editorGuides, parameters.pointHelperId)
  }
  if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y))
    throw new Error('Distance to Point: the selected Point Helper or 2D Target is unavailable.')
  const x = point.x * source.settings.metersPerPixel, y = point.y * source.settings.metersPerPixel
  const near = parameters.minVisualScale!, far = parameters.maxVisualScale!, range = parameters.distanceMeters!
  return position => near + (far - near) * Math.min(1, Math.hypot(position[0] - x, position[1] - y) / range)
}
