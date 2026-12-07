import { computeTickIntervalMs, frameToMs } from './coordinates'

export const MIN_TIMELINE_ZOOM = 0.25
export const MAX_TIMELINE_ZOOM = 20

export function clampTimelineZoom(zoom: number): number {
  return Number.isFinite(zoom) ? Math.max(MIN_TIMELINE_ZOOM, Math.min(MAX_TIMELINE_ZOOM, zoom)) : 1
}

export function clampTimelineScroll(scroll: number, trackWidth: number, zoom: number): number {
  const max = Math.max(0, trackWidth * clampTimelineZoom(zoom) - trackWidth)
  return Number.isFinite(scroll) ? Math.max(0, Math.min(max, scroll)) : 0
}

/** Keep the time under a CSS-pixel anchor fixed while zoom changes. At a
 * content edge the nearest legal scroll position takes priority. */
export function anchoredTimelineScroll(scrollPx: number, trackWidth: number, zoom: number, nextZoom: number, anchorPx: number): number {
  const anchor = Math.max(0, Math.min(trackWidth, anchorPx))
  const first = clampTimelineScroll(scrollPx, trackWidth, zoom)
  return clampTimelineScroll((first + anchor) * clampTimelineZoom(nextZoom) / clampTimelineZoom(zoom) - anchor, trackWidth, nextZoom)
}
interface TimelineRulerTick { timeMs: number; frame?: number }

/** Build only the visible tick range, including a small left gutter. When
 * zoom reaches 2x, use readable whole-frame intervals from
 * the composition FPS. All underlying key and seek times remain milliseconds. */
export function timelineRulerTicks(durationMs: number, contentWidth: number, visibleWidth: number, scrollPx: number, fps = 0): TimelineRulerTick[] {
  if (durationMs <= 0 || contentWidth <= 0 || visibleWidth <= 0) return []
  const msPerPx = durationMs / contentWidth
  const frameMs = Number.isFinite(fps) && fps > 0 ? frameToMs(1, fps) : 0
  const showFrames = frameMs > 0 && contentWidth >= visibleWidth * 2
  const desiredFrames = Math.max(1, 48 * msPerPx / frameMs)
  const magnitude = 10 ** Math.floor(Math.log10(desiredFrames))
  const frameStep = [1, 2, 5, 10].map(step => step * magnitude).find(step => step >= desiredFrames) ?? magnitude * 10
  const intervalMs = showFrames ? frameMs * frameStep : computeTickIntervalMs(contentWidth, durationMs)
  const first = Math.max(0, Math.ceil((scrollPx - 40) * msPerPx / intervalMs))
  const endMs = Math.min(durationMs, (scrollPx + visibleWidth) * msPerPx)
  const out: TimelineRulerTick[] = []
  for (let index = first; index * intervalMs <= endMs && out.length < 200; index++) {
    out.push(showFrames ? { timeMs: frameToMs(index * frameStep, fps), frame: index * frameStep } : { timeMs: index * intervalMs })
  }
  return out
}

/** Convert an overview range to one atomic zoom/scroll update in CSS pixels.
 * Resizing keeps the opposite endpoint fixed and admits a minimum 1/20 span. */
export function timelineRangeViewport(start: number, end: number, trackWidth: number) {
  const span = Math.max(1 / MAX_TIMELINE_ZOOM, Math.min(1, end - start))
  const zoomFactor = clampTimelineZoom(1 / span)
  const left = Math.max(0, Math.min(1 - span, start))
  return { zoomFactor, rawScrollLeftPx: clampTimelineScroll(left * trackWidth * zoomFactor, trackWidth, zoomFactor) }
}

/** Quantize authoring seeks to the nearest composition frame within duration.
 * Playback samples remain continuous and are never routed through this helper. */
export function timelineFrameSeek(timeMs: number, durationMs: number, fps = 0): number {
  const time = Math.max(0, Math.min(durationMs, timeMs))
  if (!Number.isFinite(fps) || fps <= 0) return time
  const frame = Math.min(Math.floor(durationMs * fps / 1000 + 1e-8), Math.round(time * fps / 1000))
  return frameToMs(frame, fps)
}

/** Position a playhead in visible CSS pixels, including the rightmost instant.
 * A playhead beyond either visible edge is omitted. */
export function visibleTimelineLineLeft(x: number, width: number, lineWidth = 2): number | null {
  if (!Number.isFinite(x) || width <= 0 || x < 0 || x > width) return null
  return Math.max(0, Math.min(x, width - lineWidth))
}
