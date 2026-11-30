import { describe, expect, it } from 'vitest'
import { createImageSelectionSnap, snapImageSelectionRect } from './selectionSnap'
import { DEFAULT_SNAP_RADIUS_PX, type SnapEngineSettings } from '../../snap/SnapEngine'
import { ImageDocumentStore } from './ImageDocumentStore'
import { editImageDocument, newImageDocument } from './operations'
import { acquireImageDocumentPackage, readImageDocumentPackage } from './output'
import type { SceneGuide } from '../../geometry/guides/SceneGuide'

const guides: SceneGuide[] = [
  { id: 'visible', axis: 'v', position: 128 },
  { id: 'hidden', axis: 'v', position: 126, hidden: true },
  { id: 'locked', axis: 'h', position: 160, locked: true },
]

const settings: SnapEngineSettings = {
  enabled: true, radiusPx: DEFAULT_SNAP_RADIUS_PX,
  targets: { guides: true, grid: false, objects: false, points: false, pixel: false, vertex: false, segment: false },
  grid: { sizePx: 32, visible: true },
  angle: { enabled: false, stepDeg: 15 }, scale: { enabled: false, stepPercent: 5 },
}
const guideEngine = createImageSelectionSnap(settings)

describe('texture selection snapping', () => {
  it('snaps points and selection edges using the zoom-scaled 2D radius', () => {
    const image = editImageDocument(newImageDocument(), { kind: 'guides', guides })
    const point = { x: 126, y: 164, width: 0, height: 0 }
    expect(snapImageSelectionRect(guideEngine, image, point, 2).point).toEqual({ x: 128, y: 160 })
    expect(snapImageSelectionRect(guideEngine, image, { ...point, x: 121 }, 2).point).toEqual({ x: 121, y: 160 })
    const rect = { x: 105.25, y: 100, width: 21, height: 13 }
    expect(snapImageSelectionRect(guideEngine, image, rect, 2).point).toEqual({ x: 107, y: 100 })
    expect(snapImageSelectionRect(guideEngine, image, { ...rect, x: 117.5 }, 2).snapped).toBe(false)
  })

  it('combines visible grid targets with guides and per-axis pixel fallback', () => {
    const image = editImageDocument(newImageDocument(), { kind: 'guides', guides })
    const targets = { ...settings.targets, grid: true, pixel: true }
    const engine = createImageSelectionSnap({ ...settings, targets })
    const point = { x: 126.2, y: 34.3, width: 0, height: 0 }
    const near = snapImageSelectionRect(engine, image, point, 4)
    expect(near.point).toEqual({ x: 128, y: 32 })
    expect(near.guides.map(guide => guide.source)).toEqual(['custom-guide', 'grid'])
    const far = snapImageSelectionRect(engine, image, { ...point, y: 37.7 }, 4)
    expect(far.point).toEqual({ x: 128, y: 38 })
    expect(far.guides.map(guide => guide.source)).toEqual(['custom-guide', 'pixel'])

    const hidden = createImageSelectionSnap({ ...settings, targets, grid: { ...settings.grid, visible: false } })
    expect(snapImageSelectionRect(hidden, image, point, 4).point).toEqual({ x: 128, y: 34 })
    const rect = { x: 62, y: 65.25, width: 13, height: 17 }
    expect(snapImageSelectionRect(engine, image, rect, 4).point).toEqual({ x: 64, y: 64 })
  })

  it('preserves portable, undoable guide metadata and shared guide locks', async () => {
    const source = newImageDocument(), store = new ImageDocumentStore(source)
    store.edit({ kind: 'guides', guides })
    const edited = store.getSnapshot().document
    expect(edited.schemaVersion).toBe(source.schemaVersion)
    expect(() => store.edit({ kind: 'guides', guides: guides.map(guide =>
      guide.locked ? { ...guide, position: 161 } : guide) })).toThrow(/Unlock/)
    expect(() => store.edit({ kind: 'guides', guides: [{ ...guides[0], position: 0.5 }] })).toThrow(/integer/)
    expect(store.getSnapshot().document).toBe(edited)
    store.undo()
    expect(store.getSnapshot().document).toBe(source)
    store.redo()
    expect(store.getSnapshot().document).toBe(edited)
    const output = await acquireImageDocumentPackage(edited, [])
    try {
      const reopened = await readImageDocumentPackage(new File([output.value], 'guides.choronoimage.json'))
      expect(reopened.document.editorGuides?.guides).toEqual(guides)
    } finally { output.release() }
  })
})
