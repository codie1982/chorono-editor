import type { EditorStateReturn } from '@/app/hooks/useEditorState'
import type { ChronoScene, Layer } from '@/lib/types'
import type { EditorCommand } from '@/lib/editor/commands-keyframe'
import { makeAddLayerCmd } from '@/lib/editor/commands-layer'
import { canPlaceLayer, placeLayerInGesture } from '@/lib/editor/placement'
import { canvasPointerWorld } from '../interactions/canvasCoordinates'
import { EditorPointerSession, type EditorPointerSample } from '../interactions/EditorPointerSession'
import type { SnapResult, Vec2 } from '@/lib/snap/SnapCandidate'
import { reachedResizeGuides } from '@/lib/canvas/math/resizeSnapping'

interface PlacementPreview { scene: ChronoScene; layer: Layer | null; command: EditorCommand | null; snapPoint?: Vec2 }

export interface ShapePlacementSessionOptions {
  getEditor: () => EditorStateReturn
  canvas: HTMLCanvasElement
  template: Layer
  start: EditorPointerSample
  eventTarget: Pick<Window, 'addEventListener' | 'removeEventListener'>
  onDraft: (layer: Layer | null) => void
  onClose: (committedId?: string) => void
  onWarning?: (message: string) => void
  /** Pure composition-pixel acquisition shared with the viewport pointer. */
  snapPoint?: (point: { x: number; y: number }) => { x: number; y: number }
  resolveSnap?: (point: Vec2, origin?: Vec2) => SnapResult
  onSnapPoint?: (point?: Vec2) => void
}

/**
 * One Add → draw gesture, adapting native primitive and grid geometry to the shared pointer
 * transaction owner. The caller begins the transaction before construction.
 * The factory template supplies one stable ID and appearance; every preview
 * appends exactly one layer to the same immutable baseline. Existing hierarchy,
 * timelines and source layers are borrowed unchanged.
 *
 * Client pointers are converted using the live canvas rectangle, including zoom
 * and pan. Up to three CSS pixels remains an empty preview; only pointer-up may
 * create default-sized geometry for a click. Larger gestures draw in composition
 * pixels, with Shift constraining shape proportions. A final pointer-up sample
 * commits one ordinary Add command, with no default-size flash on pointer-down.
 * Connected capture loss keeps the shared window fallback active. Escape,
 * disconnected capture, document replacement or conflicting source edits follow
 * EditorPointerSession cancellation. No platform handles enter saved source.
 */
export class ShapePlacementSession extends EditorPointerSession<PlacementPreview> {
  private readonly phase: { finishing: boolean }

  constructor(options: ShapePlacementSessionOptions) {
    if (!canPlaceLayer(options.template)) throw new Error('This layer does not support drag placement.')
    if (options.getEditor().getScene().layers.some(layer => layer.id === options.template.id)) {
      throw new Error('The placement layer already belongs to the scene.')
    }
    const resolve = (point: Vec2) => options.resolveSnap?.(point).point ?? options.snapPoint?.(point) ?? point
    const start = resolve(canvasPointerWorld(options.canvas, options.start.clientX, options.start.clientY))
    const phase = { finishing: false }
    let committedId: string | undefined
    super({ startClientX: options.start.clientX, startClientY: options.start.clientY, allowClick: true }, {
      getEditor: options.getEditor,
      eventTarget: options.eventTarget,
      diagnostics: { owner: 'shape-placement', details: { layerId: options.template.id,
        layerType: options.template.type, startWorldX: start.x, startWorldY: start.y } },
      preview: (base, sample) => {
        const useDefaultSize = Math.hypot(sample.clientX - options.start.clientX, sample.clientY - options.start.clientY) <= 3
        if (useDefaultSize && !phase.finishing) return { scene: base, layer: null, command: null }
        const rawEnd = canvasPointerWorld(options.canvas, sample.clientX, sample.clientY), acquisition = options.resolveSnap?.(rawEnd, start)
        const end = acquisition?.point ?? resolve(rawEnd)
        const layer = placeLayerInGesture(options.template, start, end, { useDefaultSize, constrain: sample.shiftKey })
        const command = makeAddLayerCmd(layer)
        const segment = (layer.shapeKind ?? layer.shape) === 'line' || (layer.shapeKind ?? layer.shape) === 'arrow'
        const endpoint = segment ? { x: layer.transform.x + (layer.shapeParams?.x2 ?? 0), y: layer.transform.y + (layer.shapeParams?.y2 ?? 0) }
          : { x: layer.transform.x + (end.x < start.x ? 0 : layer.size!.width), y: layer.transform.y + (end.y < start.y ? 0 : layer.size!.height) }
        return { scene: command.execute(base), layer, command,
          snapPoint: acquisition && (reachedResizeGuides(endpoint, acquisition.guides).length ||
            acquisition.candidate && Math.hypot(endpoint.x - acquisition.point.x, endpoint.y - acquisition.point.y) <= 1e-5) ? endpoint : undefined }
      },
      hasChanges: preview => preview.command !== null,
      show: preview => { options.onDraft(preview.layer); options.onSnapPoint?.(preview.snapPoint) },
      commit: (_base, preview) => {
        if (!preview.command || !preview.layer) return
        options.getEditor().commitTransaction(preview.command)
        committedId = preview.layer.id
      },
      clear: () => options.onClose(committedId),
      warning: options.onWarning,
    }, { pointerId: options.start.pointerId, currentTarget: options.canvas })
    this.phase = phase
  }

  /** Distinguish a final click from sub-threshold preview movement. The shared
   * owner still validates the initiating pointer/source and closes exactly once. */
  override finish(sample: EditorPointerSample): void {
    this.phase.finishing = true
    try { super.finish(sample) } finally { this.phase.finishing = false }
  }
}
