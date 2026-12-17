import { modelMeasurement } from '../measurement/modelMeasurement'
import { modelBoxCamera, modelBoxCameraTarget } from '../source/modelBoxView'
import type { Model3DData } from '../types'
import type { ModelInspection } from './types'
import { modelViewPreset, type ModelViewPreset } from './viewPresets'

/** Local to one selected 2D box. These choices never enter scene JSON, the
 * output camera or Undo. Only choosing a different picture source is authored. */
export interface ModelBoxPreview {
  preset?: ModelViewPreset
  display?: 'material' | 'shaded' | 'wireframe'
  grid?: boolean
}

/** Resolve the viewport camera from the evaluated layer in world metres.
 * Face views are orthographic. A selected authored camera always keeps its
 * own lens, including after Undo restores that camera. Omit inspection for
 * the normal unadorned draw so render visibility follows the output path. */
export function modelBoxInspection(data: Model3DData, preview?: ModelBoxPreview, empty = false): ModelInspection | undefined {
  const showGrid = preview?.grid ?? empty
  const display = preview?.display ?? 'material'
  if (!preview?.preset && !showGrid && display === 'material') return
  const target = modelBoxCameraTarget(data)
  const preset = !target && preview?.preset
  const view = modelBoxCamera(data)
  if (!preset && !showGrid && display === 'material') return
  const camera = preset ? modelViewPreset({ ...view, yaw: preset === 'perspective' ? view.yaw : 0,
    projection: 'orthographic' }, preset) : view
  return { camera, display, showGrid, grid: modelMeasurement(data), viewedSceneObjectId: target?.id }
}
