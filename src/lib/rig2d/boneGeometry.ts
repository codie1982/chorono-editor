import type { OverrideMap } from '../evaluator'
import { getLayerValue } from '../evaluator'
import { isVec2, type Vec2 } from '../geometry/CoordinateSystem'
import type { ChronoScene, Layer } from '../types'

// Match the two-link solver's admission for degenerate segments in px.
export const MIN_RIG_BONE_LENGTH = 1e-8

export interface RigBoneSegment {
  readonly start: Vec2
  readonly end: Vec2
}

/** Return the local endpoints of a drawn Group segment. Detached or malformed
 * metadata has no drawable segment. The optional sample applies evaluated
 * anchor channels, using the same coordinates as the affine layer transform. */
export function rigBoneLocalSegment(layer: Layer, overrides?: OverrideMap): RigBoneSegment | undefined {
  const bone = layer.bone2d
  if (layer.type !== 'group' || !layer.transform || layer.instanceOf || layer.camera25d || bone?.schemaVersion !== 1 || typeof bone.length !== 'number' ||
    !Number.isFinite(bone.length) || bone.length < MIN_RIG_BONE_LENGTH) return undefined
  const start = overrides ? {
    x: getLayerValue(overrides, layer.id, 'transform.anchorX', layer.transform.anchorX),
    y: getLayerValue(overrides, layer.id, 'transform.anchorY', layer.transform.anchorY),
  } : { x: layer.transform.anchorX, y: layer.transform.anchorY }
  const end = { x: start.x + bone.length, y: start.y }
  return isVec2(start) && isVec2(end) && end.x > start.x ? { start, end } : undefined
}

/** Admit versioned source segment metadata at scene ingress. Older layers with
 * pivot links and IK but no explicit segment remain valid. */
export function assertSceneRigBones(scene: Pick<ChronoScene, 'layers'>): void {
  for (const layer of scene.layers) {
    if (layer.bone2d !== undefined && layer.bone2d.kind !== 'target' && !rigBoneLocalSegment(layer)) {
      throw new Error('A 2D bone requires an independent Group with a finite, positive v1 segment length.')
    }
  }
}
