import { attachedPoint } from '../links/pointFrame'
import { Matrix4, Vector3 } from 'three'
import type { Layer, Timeline } from '../../types'
import type { ModelImportedPositionFrame, ModelSelection } from '../inspection/types'
import type { Model3DData } from '../types'
import { MODEL_INSTANCE_NODE_ID } from '../inspection/modelSelection'
import { PRIMITIVE_SELECTION_INSTANCE } from '../modeling/poly/primitiveSource'
import { modelScenePlacementMatrix } from '../modeling/object-tools/modelPlacementMatrix'
import { SCENE_OBJECT_SELECTION_INSTANCE } from '../source/modelSceneObjects'
import { modelChannels, readModelChannelValue, writeModelChannelValue } from './modelChannels'

const axes = ['x', 'y', 'z'] as const

/** Whether the selected channel uses an evaluator-owned imported parent frame. */
export function usesImportedMotionPosition(selection: ModelSelection): boolean {
  return !selection.instanceId.startsWith('@') && selection.nodeId !== MODEL_INSTANCE_NODE_ID
}

/** Stable position paths for native objects, source cameras and lights, and
 * imported occurrences including children in their authored hierarchy. */
export function modelMotionPositionPaths(selection?: ModelSelection): string[] {
  if (!selection) return []
  const { instanceId, nodeId } = selection
  const root = instanceId === PRIMITIVE_SELECTION_INSTANCE ? `model3d.modeling.objectsById.${nodeId}`
    : instanceId === SCENE_OBJECT_SELECTION_INSTANCE ? `model3d.sceneObjects.objectsById.${nodeId}`
      : nodeId === MODEL_INSTANCE_NODE_ID ? `model3d.content.instances.${instanceId}`
        : usesImportedMotionPosition(selection) ? `model3d.content.instances.${instanceId}.nodes.${nodeId}` : null
  return root ? axes.map(axis => `${root}.position.${axis}`) : []
}

/** Return ordered key times for this private clip, independent of playback FPS. */
export function modelMotionKeyTimes(timeline: Timeline, layerId: string, paths: readonly string[]): number[] {
  const targets = new Set(paths.map(path => `layers.${layerId}.${path}`))
  return Array.from(new Set(timeline.tracks.filter(track => targets.has(track.target))
    .flatMap(track => track.keyframes.map(key => key.timeMs)))).sort((a, b) => a - b)
}

/** Resolve the authoring pivot from one evaluated layer. Camera and light
 * positions are already scene-world metres. Native and assembly positions
 * inherit the same scene matrix as the renderer. */
export function modelMotionWorldPoint(layer: Layer, paths: readonly string[], selection: ModelSelection,
  imported?: ModelImportedPositionFrame): Vector3 | undefined {
  if (usesImportedMotionPosition(selection) || attachedPoint(layer.model3d, selection)) return imported ? new Vector3(imported.world.x, imported.world.y, imported.world.z) : undefined
  const values = paths.map(path => readModelChannelValue(layer, path))
  if (!layer.model3d || values.length !== 3 || !values.every(value => typeof value === 'number' && Number.isFinite(value))) return
  const point = new Vector3(...values as [number, number, number])
  return selection.instanceId === SCENE_OBJECT_SELECTION_INSTANCE ? point : point.applyMatrix4(modelScenePlacementMatrix(layer.model3d))
}

/** Map a viewport drag back to the editable source position at its key time.
 * Imported nodes apply just the parent-local delta to their authored value.
 * The sampled frame may contain an additional pose or presentation offset.
 * Consume a detached world point without mutating the input or its baseline. */
export function writeModelMotionWorldPoint(layer: Layer, paths: readonly string[], selection: ModelSelection,
  data: Model3DData, point: Vector3, imported?: ModelImportedPositionFrame): Layer {
  const local = point.clone()
  if (usesImportedMotionPosition(selection) || attachedPoint(data, selection)) {
    if (!imported?.editable) throw new Error('The imported object is no longer editable.')
    const parent = new Matrix4().fromArray(imported.parentToWorld)
    const determinant = parent.determinant()
    if (!Number.isFinite(determinant) || determinant === 0) throw new Error('The imported object has a singular parent transform.')
    const inverse = parent.invert()
    const original = new Vector3(imported.world.x, imported.world.y, imported.world.z).applyMatrix4(inverse)
    local.applyMatrix4(inverse).sub(original)
  } else if (selection.instanceId !== SCENE_OBJECT_SELECTION_INSTANCE) local.applyMatrix4(modelScenePlacementMatrix(data).invert())
  const available = new Set(modelChannels(data))
  return paths.reduce((next, path, index) => {
    if (!available.has(path)) return next
    const before = imported ? readModelChannelValue(layer, path) : 0
    if (typeof before !== 'number') throw new Error('The selected position channel is no longer available.')
    return writeModelChannelValue(next, path, before + local.getComponent(index))
  }, layer)
}
