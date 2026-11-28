import { SnapEngine, type SnapEngineSettings } from '../../snap/SnapEngine'
import type { SnapRect, SnapResult } from '../../snap/SnapCandidate'
import type { LayeredImageDocument } from './types'

/** Adapt the common viewport preferences to texture selections. Layer/object
 * targets belong to composition editing. Texture uses guide, grid and pixel
 * targets, with the shared engine resolving precedence per axis. */
export function createImageSelectionSnap(settings: SnapEngineSettings): SnapEngine {
  return new SnapEngine({
    ...settings,
    targets: { ...settings.targets, objects: false, parent: false, points: false, vertex: false, segment: false },
  })
}

/** Snap a texture selection edge or zero-size pointer rectangle in document
 * pixels. Guides align edges, grid aligns the origin and pixel snap rounds
 * axes without another winner. Zoom converts the screen-pixel hit radius. */
export function snapImageSelectionRect(engine: SnapEngine, document: LayeredImageDocument, rect: SnapRect, zoom: number): SnapResult {
  return engine.snapRect(rect, {
    canvasWidth: document.width, canvasHeight: document.height, otherLayers: [],
    customGuides: document.editorGuides?.guides, zoom, includeCenterAnchors: false,
  })
}
