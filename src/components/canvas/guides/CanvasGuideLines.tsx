import type { SceneGuide } from '@/lib/geometry/guides/SceneGuide'
import type { Guide } from '@/lib/snap/AlignmentGuides'
import type { CanvasViewportMetrics } from './canvasViewportMetrics'
import type { CanvasGuideEditing } from './useCanvasGuideEditing'

interface CanvasGuideLinesProps {
  guides: readonly SceneGuide[]
  frame: CanvasViewportMetrics
  selectedId: string | null
  editing?: Pick<CanvasGuideEditing, 'begin' | 'select' | 'setOpen' | 'update' | 'remove'>
  snaps?: readonly Guide[]
  artboard?: { width: number; height: number }
}

/** Convert one axis line to viewport CSS pixels while retaining its axis. */
function viewportGuidePosition(frame: CanvasViewportMetrics, axis: Guide['axis'], position: number): number {
  return axis === 'v' ? frame.originX + position * frame.scaleX : frame.originY + position * frame.scaleY
}

/** Common viewport reference lines. Persisted and transient positions arrive
 * in document pixels; only the overlay uses CSS pixels. Without edit actions
 * the lines pass pointer events through to the artboard. */
export function CanvasGuideLines({ guides, frame, selectedId, editing, snaps, artboard }: CanvasGuideLinesProps) {
  return <>{guides.filter(guide => !guide.hidden).map(guide => {
    const vertical = guide.axis === 'v'
    const position = viewportGuidePosition(frame, guide.axis, guide.position)
    if (position < 18 || position > (vertical ? frame.width : frame.height)) return null
    const edge = vertical ? frame.originY : frame.originX
    const extent = vertical ? frame.height : frame.width
    const artboardSize = artboard && (vertical ? artboard.height * frame.scaleY : artboard.width * frame.scaleX)
    const start = artboardSize === undefined ? 18 : Math.max(18, edge - 12)
    const end = artboardSize === undefined ? 0 : Math.max(0, extent - edge - artboardSize - 12)
    if (extent - end <= start) return null
    const hitArea = vertical ? { left: position - 4, width: 8, top: start, bottom: end }
      : { top: position - 4, height: 8, left: start, right: end }
    const snapped = snaps?.some(snap => snap.axis === guide.axis && snap.position === guide.position)
    const color = snapped ? 'bg-amber-300' : selectedId === guide.id ? 'bg-cyan-200' : 'bg-cyan-400/65'
    const mark = <>
      <span className={`absolute pointer-events-none ${color} group-hover:bg-cyan-100`}
        style={vertical ? { left: 4, width: 1, top: 0, bottom: 0 } : { top: 4, height: 1, left: 0, right: 0 }} />
      {artboard && vertical && <span aria-hidden="true"
        className="pointer-events-none absolute left-2 top-1 whitespace-nowrap bg-[#0e2737] px-1 text-[10px] text-cyan-200">
        x: {guide.position} px
      </span>}
    </>
    const attributes = { 'data-testid': `guide-line-${guide.id}`, 'data-guide-id': guide.id,
      'data-locked': !!guide.locked, 'data-snapped': !!snapped }
    if (!editing) return <div key={guide.id} {...attributes} aria-hidden="true"
      className="absolute pointer-events-none z-[15]" style={hitArea}>{mark}</div>
    return <button key={guide.id} {...attributes} type="button"
      aria-label={`${vertical ? 'Vertical' : 'Horizontal'} guide at ${guide.position} px`}
      title={`${vertical ? 'X' : 'Y'} ${guide.position.toFixed(2)} px${guide.locked ? ' · locked' : ' · drag to move'}`}
      className="absolute z-[15] group outline-none focus-visible:ring-2 focus-visible:ring-cyan-300"
      style={{ ...hitArea, padding: 0, border: 0, minHeight: 0, background: 'transparent',
        cursor: guide.locked ? 'pointer' : vertical ? 'col-resize' : 'row-resize' }}
      onPointerDown={event => editing.begin(guide.axis, event, guide)}
      onClick={event => { event.stopPropagation(); editing.select(guide.id); editing.setOpen(true) }}
      onKeyDown={event => {
        event.stopPropagation()
        if (event.key === 'Delete' || event.key === 'Backspace') { event.preventDefault(); editing.remove(guide) }
        if (!guide.locked && ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) {
          event.preventDefault()
          const direction = event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 1
          editing.update(guide, { position: guide.position + direction * (event.shiftKey ? 10 : 1) })
        }
      }}>{mark}</button>
  })}
    {snaps?.filter(snap => snap.source === 'grid' || snap.source === 'pixel').map(snap => {
      const vertical = snap.axis === 'v', position = viewportGuidePosition(frame, snap.axis, snap.position)
      if (position < 18 || position > (vertical ? frame.width : frame.height)) return null
      return <span key={snap.axis} data-snap-source={snap.source} aria-hidden="true"
        className="absolute z-[15] pointer-events-none bg-amber-300"
        style={vertical ? { left: position, width: 1, top: 18, bottom: 0 }
          : { top: position, height: 1, left: 18, right: 0 }} />
    })}
  </>
}
