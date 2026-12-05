/** Screen-space closure hit policy for a line/continued contour, independent
 * from the UI's right-click Auto Close preference. At least three
 * distinct anchors are required; CSS distance stays constant across pan/zoom.
 * Only the owning contour's opposite endpoint is eligible (never auto-weld).
 * Degenerate collinear closed contours remain valid stroke-only geometry. */
export function shouldAutoClose(points: readonly { x: number; y: number }[], target: { x: number; y: number },
  pointer: { x: number; y: number }, zoom: number, existingCount = 0): boolean {
  return Number.isFinite(zoom) && zoom > 0 && points.length + existingCount >= 3
    && Math.hypot(pointer.x - target.x, pointer.y - target.y) * zoom <= 10
}

/** Finish a fresh line as a closed path after four distinct anchors. The
 * 1e-7 px tolerance ignores coincident anchors. Counting stops at four and
 * does not affect the separate return-to-start/continuation click policy. */
export function canAutoCloseNewSplineLine(points: readonly { x: number; y: number }[]): boolean {
  const distinct: { x: number; y: number }[] = []
  for (const point of points) {
    if (!distinct.some(other => Math.hypot(point.x - other.x, point.y - other.y) < 1e-7)) distinct.push(point)
    if (distinct.length === 4) return true
  }
  return false
}
