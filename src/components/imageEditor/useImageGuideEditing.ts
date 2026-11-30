import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { imageId, type ImageDocumentStore, type LayeredImageDocument } from '@/lib/asset/imageDocument'
import { assertCurrentSceneGuide, readSceneGuides, type SceneGuide } from '@/lib/editor/guides/SceneGuides'
import { canvasPointerWorld } from '../canvas/interactions/canvasCoordinates'
import { PointerGestureSession } from '../canvas/interactions/PointerGestureSession'
import { guideDragPosition } from '../canvas/guides/guideDragPosition'

/** Adapt the shared guide controls and pointer capture to the texture draft.
 * Movement lives in a local preview until release. Source publication uses
 * one image history edit. Switching documents or unmounting discards preview. */
export function useImageGuideEditing({ store, document, canvas, disabled, onBusy }: {
  store: ImageDocumentStore
  document: LayeredImageDocument
  canvas: HTMLCanvasElement
  disabled: boolean
  onBusy: (active: boolean) => void
}) {
  const [selectedId, select] = useState<string | null>(null)
  const [open, setOpen] = useState(false)
  const [error, reportError] = useState('')
  const [preview, setPreview] = useState<SceneGuide | null>(null)
  const active = useRef<PointerGestureSession | null>(null)
  const committed = readSceneGuides(document).guides
  const guides = preview ? [...committed.filter(guide => guide.id !== preview.id), preview] : committed
  useEffect(() => {
    select(null); setOpen(false); reportError(''); setPreview(null)
    return () => {
      if (!active.current) return
      active.current.dispose(); active.current = null
      onBusy(false)
    }
  }, [store, document.id, canvas, onBusy])

  /** Publish a complete guide list against the rendered document identity. */
  function dispatch(id: string | null, edit: (guides: readonly SceneGuide[]) => readonly SceneGuide[]): boolean {
    if (disabled || active.current) return false
    try {
      if (store.getSnapshot().document !== document) throw new Error('The texture changed. Start the guide edit again.')
      store.edit({ kind: 'guides', guides: edit(committed) })
      select(id); reportError('')
      return true
    } catch (error) { reportError(String(error)); return false }
  }

  /** The raster selection and move tools align to integer document edges. */
  function add(axis: SceneGuide['axis'], position: number): void {
    const id = imageId()
    dispatch(id, current => [...current, { id, axis, position: Math.round(position) }])
  }

  function update(guide: SceneGuide, patch: Partial<Pick<SceneGuide, 'position' | 'hidden' | 'locked'>>): boolean {
    return dispatch(guide.id, current => {
      assertCurrentSceneGuide(current, guide)
      const position = Math.round(patch.position ?? guide.position)
      return current.map(item => item.id === guide.id ? { ...item, ...patch, position } : item)
    })
  }

  function remove(guide: SceneGuide): boolean {
    return dispatch(null, current => {
      assertCurrentSceneGuide(current, guide)
      return current.filter(item => item.id !== guide.id)
    })
  }

  function close(): void {
    active.current?.cancel('escape')
    setOpen(false); select(null); reportError('')
  }

  /** A ruler click adds at the clicked axis position. Guide-line drags retain
   * the initial grab offset. Recheck source on every sample and on release. */
  function begin(axis: SceneGuide['axis'], event: PointerEvent<HTMLElement>, existing?: SceneGuide): void {
    if (disabled || event.button !== 0 || active.current) return
    event.preventDefault(); event.stopPropagation()
    event.currentTarget.focus({ preventScroll: true })
    try {
      const source = store.getSnapshot()
      if (source.document !== document) throw new Error('The texture changed. Start the guide edit again.')
      if (existing) {
        assertCurrentSceneGuide(committed, existing)
        select(existing.id)
        if (existing.locked) return
      }
      const origin = canvasPointerWorld(canvas, event.clientX, event.clientY)
      const id = existing?.id ?? imageId()
      const eventTarget = canvas.ownerDocument.defaultView
      if (!eventTarget) return
      reportError('')
      const at = (sample: { clientX: number; clientY: number }): SceneGuide => {
        if (store.getSnapshot() !== source) throw new Error('The texture changed during the guide drag.')
        const point = canvasPointerWorld(canvas, sample.clientX, sample.clientY)
        const position = Math.round(guideDragPosition(axis, origin, point, existing?.position))
        return { ...existing, id, axis, position }
      }
      const finish = () => {
        active.current = null
        setPreview(null)
        onBusy(false)
      }
      active.current = new PointerGestureSession({
        eventTarget, diagnostics: { owner: 'texture-guide', details: { guideId: id, axis } },
        move: sample => setPreview(at(sample)),
        up: sample => {
          try {
            const guide = at(sample)
            if (!existing || existing.position !== guide.position) {
              store.edit({ kind: 'guides', guides: existing
                ? committed.map(item => item.id === id ? guide : item)
                : [...committed, guide] })
            }
            select(id)
          } catch (error) { reportError(String(error)) }
          finally { finish() }
        },
        cancel: finish, error: error => reportError(String(error)),
      }, { pointerId: event.pointerId, currentTarget: canvas, button: event.button, pointerType: event.pointerType })
      onBusy(true)
    } catch (error) { reportError(String(error)) }
  }

  return { guides, selectedId, selected: committed.find(guide => guide.id === selectedId),
    select, open, setOpen, error, reportError, add, update, remove, close, begin }
}
