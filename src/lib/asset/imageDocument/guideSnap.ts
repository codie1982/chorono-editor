import { DEFAULT_SNAP_RADIUS_PX, SnapEngine } from '../../snap/SnapEngine'
import type { SnapRect, SnapResult } from '../../snap/SnapCandidate'
import type { LayeredImageDocument } from './types'

const guideEngine = new SnapEngine({
  enabled: true, radiusPx: DEFAULT_SNAP_RADIUS_PX,
  targets: { guides: true, grid: false, objects: false, points: false, pixel: false, vertex: false, segment: false },
  grid: { sizePx: 20 }, angle: { enabled: false, stepDeg: 15 }, scale: { enabled: false, stepPercent: 5 },
})

/** Snap a texture selection edge (or a zero-size pointer rectangle) through
 * the 2D engine. Guides and rectangle positions are in document pixels.
 * Zoom converts the shared CSS-pixel tolerance without baking in device DPR. */
export function snapImageGuideRect(document: LayeredImageDocument, rect: SnapRect, zoom: number): SnapResult {
  return guideEngine.snapRect(rect, {
    canvasWidth: document.width, canvasHeight: document.height, otherLayers: [],
    customGuides: document.editorGuides?.guides, zoom, includeCenterAnchors: false,
  })
}
