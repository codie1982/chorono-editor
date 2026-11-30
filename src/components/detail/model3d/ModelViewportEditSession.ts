import type { ChronoScene, Layer } from '@/lib/types'
import { EditorPointerSession, type EditorPointerSample, type EditorPointerStart } from '@/components/canvas/interactions/EditorPointerSession'
import type { ModelGizmo, ModelSelection } from '@/lib/model3d/inspection/types'
import type { Model3DData } from '@/lib/model3d/types'
import { transformSelection, type ModelAxis, type ModelTransformTool } from '@/lib/model3d/inspection/transformSelection'
import type { ModelClipEditor } from '../ModelContentTimeline'
interface Preview { scene: ChronoScene; layer: Layer }
export type ModelViewportEdit = (data: Model3DData, dx: number, dy: number) => Model3DData

/** 3D object and control-point edits share the existing pointer transaction.
 * Samples are CSS offsets from the detached start. Apply publishes the local
 * history as one main Undo. Cancel or stale source rolls back through the
 * common EditorPointerSession without rewriting the authored scene. */
export class ModelViewportEditSession extends EditorPointerSession<Preview> {
  constructor(start: EditorPointerStart & { clientX: number; clientY: number }, model: ModelClipEditor, getModel: () => ModelClipEditor,
    edit: ModelViewportEdit, clear: () => void, owner: string) {
    const initial = model.previewLayer
    model.playback.handlePause(); model.editor.beginTransaction()
    super({ startClientX: start.clientX, startClientY: start.clientY, minDragDistance: 2 }, {
      getEditor: () => getModel().editor, eventTarget: window,
      preview: (base, sample: EditorPointerSample) => {
        const layer = { ...initial, model3d: edit(initial.model3d!, sample.clientX - start.clientX, sample.clientY - start.clientY) }
        return { layer, scene: model.commandForLayer(layer, base).execute(base) }
      },
      hasChanges: p => JSON.stringify(p.layer) !== JSON.stringify(initial), show: () => {},
      commit: (base, p) => getModel().editor.commitTransaction(model.commandForLayer(p.layer, base)), clear,
      warning: message => getModel().setError(message), diagnostics: { owner },
    }, start)
  }
}

/** Convert a pointer delta in CSS pixels to signed source metres along one projected translation handle. */
export function modelMoveAxisDelta(axis: ModelAxis, gizmo: ModelGizmo, dx: number, dy: number): number {
  const endpoint = gizmo.axes[axis], x = endpoint.x - gizmo.origin.x, y = endpoint.y - gizmo.origin.y
  const length2 = x * x + y * y
  return length2 > .001 ? (dx * x + dy * y) / length2 * gizmo.unitsPerHandle[axis] : 0
}

/** Convert a drag on one projected axis into the model operation's local
 * units, degrees or scale factor. Collapsed axes contribute zero motion. */
export function modelGizmoEdit(selection: ModelSelection, tool: ModelTransformTool, axis: ModelAxis, gizmo: ModelGizmo): ModelViewportEdit {
  const endpoint = gizmo.axes[axis], x = endpoint.x - gizmo.origin.x, y = endpoint.y - gizmo.origin.y, length = Math.hypot(x, y)
  return (data, dx, dy) => {
    const projected = length > Math.sqrt(.001) ? (dx * x + dy * y) / length : 0
    const delta = tool === 'move' ? modelMoveAxisDelta(axis, gizmo, dx, dy)
      : tool === 'rotate' ? projected * .6 : Math.exp(Math.max(-700, Math.min(700, projected)) / 100)
    return transformSelection(data, selection, tool, axis, delta)
  }
}
