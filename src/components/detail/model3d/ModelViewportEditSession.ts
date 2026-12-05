import type { ChronoScene, Layer } from '@/lib/types'
import { EditorPointerSession, type EditorPointerSample, type EditorPointerStart } from '@/components/canvas/interactions/EditorPointerSession'
import type { ModelGizmo, ModelSelection } from '@/lib/model3d/inspection/types'
import type { Model3DData } from '@/lib/model3d/types'
import type { ModelInventory } from '@/lib/model3d/content/types'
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
      getEditor: () => getModel().editor, eventTarget: start.currentTarget.ownerDocument.defaultView ?? window,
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

/** Convert a drag on one projected axis into the model operation's local
 * units, degrees or scale factor. The prepared inventory enables the first
 * transform of an imported model in the same draft command. */
export function modelGizmoEdit(selection: ModelSelection, tool: ModelTransformTool, axis: ModelAxis, gizmo: ModelGizmo,
  resolveDelta: (delta: number) => number = delta => delta, inventory?: ModelInventory): ModelViewportEdit {
  return (data, dx, dy) => transformSelection(data, selection, tool, axis, resolveDelta(gizmoAxisDelta(tool, axis, gizmo, dx, dy)), inventory)
}

/** Map CSS pixels on a single screen axis to the gesture's source unit. */
export function gizmoAxisDelta(tool: ModelTransformTool, axis: ModelAxis, gizmo: ModelGizmo, dx: number, dy: number): number {
  const endpoint = gizmo.axes[axis], x = endpoint.x - gizmo.origin.x, y = endpoint.y - gizmo.origin.y, length = Math.hypot(x, y)
  const projected = length > Math.sqrt(.001) ? (dx * x + dy * y) / length : 0
  return tool === 'move' ? projected / Math.max(length, Math.sqrt(.001)) * gizmo.unitsPerHandle[axis]
    : tool === 'rotate' ? projected * .6 : Math.exp(Math.max(-700, Math.min(700, projected)) / 100)
}
