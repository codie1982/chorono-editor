import type { EditorCommand } from '@/lib/editor/commands-keyframe'
import type { ChronoScene } from '@/lib/types'
import { EditorPointerSession, type EditorPointerSample, type EditorPointerStart } from '@/components/canvas/interactions/EditorPointerSession'
import type { ModelGizmo, ModelSelection } from '@/lib/model3d/inspection/types'
import type { Model3DData } from '@/lib/model3d/types'
import type { ModelInventory } from '@/lib/model3d/content/types'
import { transformSelection, type ModelAxis, type ModelTransformTool } from '@/lib/model3d/inspection/transformSelection'
import type { ModelClipEditor } from '../ModelContentTimeline'
interface Preview { scene: ChronoScene; command?: EditorCommand }
export type ModelViewportEdit = (data: Model3DData, dx: number, dy: number) => Model3DData
export interface ModelViewportCommandDrag {
  prepare(dx: number, dy: number): EditorCommand | undefined
  onCommit(): void
}

/** 3D object and control-point edits share the existing pointer transaction.
 * Samples are CSS offsets from the detached start. Apply publishes the local
 * history as one main Undo. Cancel or stale source rolls back through the
 * common EditorPointerSession without rewriting the authored scene. */
export class ModelViewportEditSession extends EditorPointerSession<Preview> {
  constructor(start: EditorPointerStart & { clientX: number; clientY: number }, model: ModelClipEditor, getModel: () => ModelClipEditor,
    edit: ModelViewportEdit | ModelViewportCommandDrag, clear: () => void, owner: string) {
    const initial = model.previewLayer
    model.playback.handlePause(); model.editor.beginTransaction()
    super({ startClientX: start.clientX, startClientY: start.clientY, minDragDistance: 2 }, {
      getEditor: () => getModel().editor, eventTarget: start.currentTarget.ownerDocument.defaultView ?? window,
      preview: (base, sample: EditorPointerSample) => {
        const dx = sample.clientX - start.clientX, dy = sample.clientY - start.clientY
        if (typeof edit !== 'function') {
          const command = edit.prepare(dx, dy)
          return { command, scene: command?.execute(base) ?? base }
        }
        const layer = { ...initial, model3d: edit(initial.model3d!, dx, dy) }
        const command = JSON.stringify(layer) === JSON.stringify(initial) ? undefined : model.commandForLayer(layer, base)
        return { command, scene: command?.execute(base) ?? base }
      },
      hasChanges: preview => !!preview.command, show: () => {},
      commit: (_base, preview) => {
        if (!preview.command) return
        getModel().editor.commitTransaction(preview.command)
        if (typeof edit !== 'function') edit.onCommit()
      }, clear,
      warning: message => getModel().setError(message), diagnostics: { owner },
    }, start)
  }
}

/** Convert a drag on one projected axis into the model operation's local
 * units, degrees or scale factor. The prepared inventory enables the first
 * transform of an imported model in the same draft command. */
export function modelGizmoEdit(selection: ModelSelection, tool: ModelTransformTool, axis: ModelAxis, gizmo: ModelGizmo,
  resolveDelta: (delta: number) => number = delta => delta, inventory?: ModelInventory, basis?: import('@/lib/model3d/inspection/transformSelection').ModelTransformBasis): ModelViewportEdit {
  const target = modelGizmoSource(gizmo, tool, axis)
  return (data, dx, dy) => transformSelection(data, selection, tool, target.axis, resolveDelta(gizmoAxisDelta(tool, axis, gizmo, dx, dy)), inventory, basis ?? target.basis)
}
/** Map gesture coordinates to the editable source axis, retaining uniform
 * scaling when a projected axis has no shear-free authored counterpart. */
export function modelGizmoSource(gizmo: ModelGizmo | null, tool: ModelTransformTool, axis: ModelAxis) {
  const scaleAxis = tool === 'scale' ? gizmo?.scaleAxes?.[axis] : undefined
  return { axis: scaleAxis ?? axis, basis: { direction: tool === 'rotate' ? gizmo?.rotationAxes?.[axis] : gizmo?.sourceAxes?.[axis],
    uniformScale: tool === 'scale' && !!gizmo?.scaleAxes && !scaleAxis } }
}

/** Map CSS pixels on a single screen axis to the gesture's source unit. */
export function gizmoAxisDelta(tool: ModelTransformTool, axis: ModelAxis, gizmo: ModelGizmo, dx: number, dy: number): number {
  const endpoint = gizmo.axes[axis], x = endpoint.x - gizmo.origin.x, y = endpoint.y - gizmo.origin.y, length = Math.hypot(x, y)
  if (length <= Math.sqrt(.001) && gizmo.transformSpace === 'view' && axis === 'z') {
    return tool === 'move' ? -dy / 65 * gizmo.unitsPerHandle.z : tool === 'rotate' ? -dy * .6 : Math.exp(Math.max(-700, Math.min(700, -dy)) / 100)
  }
  const projected = length > Math.sqrt(.001) ? (dx * x + dy * y) / length : 0
  return tool === 'move' ? projected / Math.max(length, Math.sqrt(.001)) * gizmo.unitsPerHandle[axis]
    : tool === 'rotate' ? projected * .6 : Math.exp(Math.max(-700, Math.min(700, projected)) / 100)
}
