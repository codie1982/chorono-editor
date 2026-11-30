import { Matrix4, Vector3 } from 'three'
import type { Model3DData } from '@/lib/model3d/types'
import type { ModelInspection, ModelInspector, ModelResourceLookup, ModelSelection } from '@/lib/model3d/inspection/types'
import { PRIMITIVE_SELECTION_INSTANCE } from '@/lib/model3d/modeling/poly/primitiveSource'
import { modelPlacementMatrix } from '@/lib/model3d/modeling/object-tools/modelPlacementMatrix'
import { collectModelSnapTargets } from '@/lib/model3d/modeling/object-tools/collectModelSnapTargets'
import { modelAxisSnap, type ModelAxisSnap } from '@/lib/model3d/modeling/object-tools/modelAxisSnap'
import { projectScenePoint } from '@/lib/model3d/inspection/sceneTargetProjection'
import { modelSnapGridStep, type ModelSnapSettings } from './ModelSnapControls'
import type { ModelAxis, ModelTransformTool } from '@/lib/model3d/inspection/transformSelection'
import { snapIncrement } from '@/lib/snap/snapIncrement'
import { modelMeasurement } from '@/lib/model3d/measurement/modelMeasurement'

/** Capture one native gesture's immutable targets and camera at acquisition.
 * Reuses the inspector's actual mesh-world transform (including turntable and
 * scene placement), visible logical topology and frontmost object picking.
 * Returns only a scalar delta mapper; pointer transaction/source CAS remains
 * with ModelViewportEditSession. UI markers are view-only and clear on finish.
 * Disabled, imported-node and unavailable query profiles preserve the delta. */
export function prepareModelSnapEdit(data: Model3DData, selection: ModelSelection, tool: ModelTransformTool, axis: ModelAxis,
  settings: ModelSnapSettings, inspector: ModelInspector | undefined, view: ModelInspection, width: number, height: number,
  lookup: ModelResourceLookup, show: (hit?: ModelAxisSnap) => void): (delta: number) => number {
  if (!settings.enabled || selection.instanceId !== PRIMITIVE_SELECTION_INSTANCE) return delta => delta
  if (tool === 'rotate') return delta => settings.angle ? snapIncrement(delta, settings.angleDegrees ?? 15) : delta
  if (tool === 'scale') return delta => settings.scale ? Math.max(.001, snapIncrement(delta, (settings.scalePercent ?? 5) / 100)) : delta
  const object = data.modeling?.objects.find(object => object.id === selection.nodeId), world = inspector?.uvWorldMatrix?.(data, selection, lookup)
  if (!object || !world || !inspector?.poly) return delta => delta
  const sceneMatrix = new Matrix4().fromArray(world).multiply(modelPlacementMatrix(object).invert())
  const project = (p: { x: number; y: number; z: number }) => {
    const world = new Vector3(p.x, p.y, p.z).applyMatrix4(sceneMatrix)
    return projectScenePoint(world, view.camera, width, height, view.clipNear ?? .001, view.clipFar ?? 10000)
  }
  const visible = (id: string, x: number, y: number) => {
    const picked = inspector.pick(data, x, y, width, height, view, lookup)
    return !picked || picked.instanceId === PRIMITIVE_SELECTION_INSTANCE && picked.nodeId === id
  }
  const targets = collectModelSnapTargets(data, object.id, settings,
    id => inspector.poly!.project(data, id, width, height, { ...view, polyXray: false, polySnapMidpoints: settings.midpoints }, lookup), visible)
    .filter(target => { const p = project(target.point); return !!p && (target.type !== 'origin' || visible(target.id.split(':')[0], p.x, p.y)) })
  return delta => {
    const hit = modelAxisSnap(object.position, axis, delta, targets, project, settings.radiusPx ?? 10, modelSnapGridStep(settings, modelMeasurement(data)))
    show(hit.screen ? hit : undefined); return hit.delta
  }
}
