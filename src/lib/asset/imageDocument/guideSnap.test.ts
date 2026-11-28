import { describe, expect, it } from 'vitest'
import { snapImageGuideRect } from './guideSnap'
import { ImageDocumentStore } from './ImageDocumentStore'
import { editImageDocument, newImageDocument } from './operations'
import { acquireImageDocumentPackage, readImageDocumentPackage } from './output'
import type { SceneGuide } from '../../geometry/guides/SceneGuide'

const guides: SceneGuide[] = [
  { id: 'visible', axis: 'v', position: 128 },
  { id: 'hidden', axis: 'v', position: 126, hidden: true },
  { id: 'locked', axis: 'h', position: 160, locked: true },
]

describe('texture guide snapping', () => {
  it('snaps points and selection edges using the zoom-scaled 2D radius', () => {
    const image = editImageDocument(newImageDocument(), { kind: 'guides', guides })
    const point = { x: 126, y: 164, width: 0, height: 0 }
    expect(snapImageGuideRect(image, point, 2).point).toEqual({ x: 128, y: 160 })
    expect(snapImageGuideRect(image, { ...point, x: 121 }, 2).point).toEqual({ x: 121, y: 160 })
    const rect = { x: 105.25, y: 100, width: 21, height: 13 }
    expect(snapImageGuideRect(image, rect, 2).point).toEqual({ x: 107, y: 100 })
    expect(snapImageGuideRect(image, { ...rect, x: 117.5 }, 2).snapped).toBe(false)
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
