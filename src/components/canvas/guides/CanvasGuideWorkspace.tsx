import type { RefObject } from 'react'
import type { ChronoScene } from '@/lib/types'
import type { EditorStateReturn } from '@/app/hooks/useEditorState'
import { Rulers } from '../overlays/Rulers'
import { useCanvasGuideEditing } from './useCanvasGuideEditing'
import { useViewportCursor } from './useViewportCursor'
import { useCanvasViewportMetrics } from './useCanvasViewportMetrics'
import { CanvasGuideLines } from './CanvasGuideLines'
import { GuideInspector } from './GuideInspector'
import { PrecisionMarker } from '../overlays/PrecisionMarker'
import type { SnapResult, Vec2 } from '@/lib/snap/SnapCandidate'

export interface CanvasGuideWorkspaceProps {
  scene: ChronoScene
  editor: EditorStateReturn
  canvasRef: RefObject<HTMLCanvasElement>
  containerEl: HTMLDivElement
  composition: { width: number; height: number }
  zoom: number
  pan: { x: number; y: number }
  selectedRect?: { x: number; y: number; width: number; height: number }
  showRulers: boolean
  showGuides: boolean
  enabled: boolean
  /** Pan navigation does not need the decorative cursor point/crosshair. */
  cursorEnabled?: boolean
  /** Pointer feedback also works while guide editing is disabled for a tool. */
  pointerEnabled?: boolean
  resolveSnap?: (point: Vec2) => SnapResult
  onWarning?: (message: string) => void
}

/** Composition-aware editor chrome for persisted guides and cursor rulers.
 * Mount outside the zoomed artboard wrapper: positions convert through the
 * actual canvas CSS rectangle into viewport-relative pixels. Guides extend
 * through the work area, retain precise source positions, and never enter the
 * scene renderer/export. The guide hook owns transactions; object selection is
 * deliberately untouched by line/inspector events. Global visibility is local
 * viewport state; per-guide hidden/locked flags are portable source data.
 * The pointer marker stays 12 CSS pixels through pan/zoom. It is decorative,
 * hit-transparent editor chrome and is never submitted to a scene renderer. */
export function CanvasGuideWorkspace(props: CanvasGuideWorkspaceProps) {
  const { canvasRef, containerEl, composition, zoom, pan, selectedRect, showRulers, showGuides, enabled } = props
  const editing = useCanvasGuideEditing(props)
  const rawCursor = useViewportCursor(containerEl, canvasRef, (props.pointerEnabled ?? enabled) && (showRulers || !!props.resolveSnap) && props.cursorEnabled !== false, `${zoom}:${pan.x}:${pan.y}`)
  const snap = rawCursor && props.resolveSnap?.(rawCursor)
  const cursor = snap?.snapped ? snap.point : rawCursor
  const frame = useCanvasViewportMetrics(containerEl, canvasRef.current, composition, zoom, pan)
  const sx = cursor ? frame.originX + cursor.x * frame.scaleX : 0
  const sy = cursor ? frame.originY + cursor.y * frame.scaleY : 0
  return <>
    {cursor && <div data-testid="canvas-cursor-crosshair" data-x={cursor.x} data-y={cursor.y} data-snapped={!!snap?.snapped}
      data-snap-targets={snap?.guides.map(guide => guide.source).join(',') ?? ''} className="absolute top-[18px] left-[18px] right-0 bottom-0 overflow-hidden pointer-events-none z-10">
      {showRulers && <><div className="absolute top-0 bottom-0 border-l border-cyan-300/35" style={{ left: sx - 18 }} />
      <div className="absolute left-0 right-0 border-t border-cyan-300/35" style={{ top: sy - 18 }} /></>}
      {snap?.candidate && (snap.candidate.type === 'geometry' || snap.candidate.type === 'pathTangent') ?
        <PrecisionMarker candidate={snap.candidate} x={sx - 18} y={sy - 18} width={containerEl.clientWidth - 18}
          height={containerEl.clientHeight - 18} /> :
      <svg data-testid="canvas-cursor-point" aria-hidden="true" width={12} height={12} viewBox="0 0 12 12"
        className="absolute pointer-events-none" style={{ left: sx - 18, top: sy - 18, transform: 'translate(-50%, -50%)' }}>
        <circle cx={6} cy={6} r={4.25} fill="#0f172a" stroke={snap?.snapped ? '#fbbf24' : '#67e8f9'} strokeWidth={snap?.snapped ? 2 : 1.25} />
        <circle cx={6} cy={6} r={1.5} fill="#ecfeff" />
      </svg>}
    </div>}
    {showGuides && enabled && <CanvasGuideLines frame={frame} guides={editing.guides}
      editing={editing} selectedId={editing.selectedId} />}
    {showRulers && <Rulers composition={composition} zoom={zoom} pan={pan} containerEl={containerEl} canvasEl={canvasRef.current} metrics={frame}
      selectedRect={selectedRect} cursor={cursor} onBeginGuide={enabled ? editing.begin : undefined}
      onCreateGuide={enabled ? editing.add : undefined} onManageGuides={enabled ? () => editing.setOpen(value => !value) : undefined} />}
    {enabled && editing.open && <GuideInspector editing={editing} />}
    {enabled && !editing.open && editing.error && <div role="alert" className="absolute top-7 left-7 z-50 bg-slate-950 p-2 text-xs text-amber-200">{editing.error}</div>}
  </>
}
