import type { ImageDocumentStore, LayeredImageDocument } from '@/lib/asset/imageDocument'
import type { Guide } from '@/lib/snap/AlignmentGuides'
import { Rulers } from '../canvas/overlays/Rulers'
import { CanvasGuideLines } from '../canvas/guides/CanvasGuideLines'
import { GuideInspector } from '../canvas/guides/GuideInspector'
import { useCanvasViewportMetrics } from '../canvas/guides/useCanvasViewportMetrics'
import { useImageGuideEditing } from './useImageGuideEditing'

const NO_TRANSFORM_PAN = { x: 0, y: 0 }

/** Pin the shared rulers, guides and controls outside the native scrollport.
 * The actual canvas rect supplies both tick and line positions during pan. */
export function ImageCanvasRulers({ viewport, canvas, document, store, zoom, snaps, disabled, onBusy, rulers, guides }: {
  viewport: HTMLDivElement
  canvas: HTMLCanvasElement
  document: LayeredImageDocument
  store: ImageDocumentStore
  zoom: number
  snaps?: readonly Guide[]
  disabled: boolean
  onBusy: (active: boolean) => void
  rulers: boolean
  guides: boolean
}) {
  const metrics = useCanvasViewportMetrics(viewport, canvas, document, zoom, NO_TRANSFORM_PAN, { trackScroll: true })
  const editing = useImageGuideEditing({ store, document, canvas, disabled, onBusy })
  return <>
    <CanvasGuideLines guides={guides ? editing.guides : []} frame={metrics} selectedId={editing.selectedId}
      editing={editing.open && !disabled ? editing : undefined} snaps={snaps} artboard={document} />
    {rulers && <Rulers composition={document} zoom={zoom} pan={NO_TRANSFORM_PAN}
      containerEl={viewport} canvasEl={canvas} metrics={metrics}
      onBeginGuide={disabled ? undefined : editing.begin} onCreateGuide={disabled ? undefined : editing.add}
      onManageGuides={disabled ? undefined : () => editing.setOpen(value => !value)} />}
    {editing.open && !disabled && <GuideInspector editing={editing} units="document px" />}
    {!editing.open && editing.error && <div role="alert" className="absolute top-7 left-7 z-50 bg-slate-950 p-2 text-xs text-amber-200">
      {editing.error}
    </div>}
  </>
}
