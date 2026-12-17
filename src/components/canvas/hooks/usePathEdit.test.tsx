import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, expect, it, vi } from 'vitest'
import { useEditorState, type EditorStateReturn } from '@/app/hooks/useEditorState'
import { emptyScene, newPathStrokeLayer, newTimeline } from '@/lib/defaults'
import { resolveLayerWorldMatrix } from '@/lib/geometry/resolveLayerWorldMatrix'
import { getEditablePath } from '@/lib/path/editablePath'
import { pathStrokeGeometry } from '@/lib/path/pathStrokeGeometry'
import { buildViewportTransformCommands } from '@/lib/editor/viewportTransformEdits'
import type { ActiveDrag } from '../types/canvasDragTypes'
import { usePathEdit, type UsePathEditReturn } from './usePathEdit'
import { previewGeometryDrag } from './drag/geometryDragPreview'
import { commitCanvasDrag } from './drag/commitCanvasDrag'

let tree: ReactTestRenderer
afterEach(() => { act(() => tree?.unmount()) })

/** Exercise the actual hook, preview, viewport commit and history. Supply Pen
 * gestures in local pixels, mapping them into a reflected, scaled viewport. */
function fixture(customPath: string) {
  const source = newPathStrokeLayer(), scene = emptyScene(), timeline = newTimeline()
  source.pathStroke!.path = { shapeType: 'custom', customPath }
  source.pathStroke!.trim.mode = 'movingSegment'
  source.transform.scaleX = -2
  source.transform.scaleY = 1.5
  timeline.layerIds = [source.id]
  timeline.tracks = [{ target: `layers.${source.id}.pathStroke.trim.offset`,
    keyframes: [{ id: 'trim', value: .25, timeMs: 0, easing: { type: 'linear' } }] }]
  scene.timelines = [timeline]
  scene.layers = [source]
  const dragRef: { current: ActiveDrag | null } = { current: null }
  let editor!: EditorStateReturn, pen!: UsePathEditReturn
  function Harness() {
    editor = useEditorState(scene)
    pen = usePathEdit({ editorRef: { current: editor }, sceneRef: { current: editor.getScene() },
      dragRef, startDrag: vi.fn(), selectedId: source.id, toolMode: 'pen', zoom: 1, timeMs: 0 })
    return null
  }
  act(() => { tree = create(<Harness />) })
  const layer = () => editor.getScene().layers[0]
  function gesture(x: number, y: number, dx = 0, dy = 0) {
    const world = resolveLayerWorldMatrix(layer(), editor.getScene())
    const start = world.applyToPoint({ x, y }), delta = world.applyToVector({ x: dx, y: dy })
    const pointer = { clientX: start.x, clientY: start.y, pointerId: 1, shiftKey: false, metaKey: false, ctrlKey: false }
    let handled = false
    act(() => {
      handled = pen.tryStartPathEdit(layer(), start.x, start.y, pointer as React.PointerEvent)
      const drag = dragRef.current
      if (drag?.kind !== 'newAnchorDraw' && drag?.kind !== 'pathPoint') return
      dragRef.current = null
      const base = editor.getScene()
      const preview = previewGeometryDrag({ base, drag, delta,
        event: { ...pointer, clientX: start.x + delta.x, clientY: start.y + delta.y },
        snap: { grid: false, pixel: false, size: 10 } })
      if (!preview.changes.length) { editor.cancelTransaction(); return }
      expect(preview.changes[0].changedProperties).toEqual(['pathStroke.path.customPath'])
      commitCanvasDrag(editor, base, drag, preview, {
        onSelectLayer: vi.fn(),
        planTransform: (snapshot, changes) => buildViewportTransformCommands(snapshot, changes,
          { timelineId: timeline.id, timeMs: 0, timeBasis: 'local', autoKeyframe: true }),
      })
    })
    return handled
  }
  return { source, layer, scene, gesture, tool: () => pen, getEditor: () => editor }
}

it('draws Custom corners and mirrored handles in place, preserving visible geometry across undo and reopen', () => {
  const { source, gesture, layer, getEditor, scene } = fixture('')
  expect(gesture(0, 0, 10, 20)).toBe(true)
  expect(gesture(80, 0, 10, -20)).toBe(true)
  expect(gesture(160, 0)).toBe(true)
  expect(gesture(10, 20, 0, 10)).toBe(true)
  expect(gesture(160, 0, 20, 0)).toBe(true)
  const edited = structuredClone(layer())
  expect(pathStrokeGeometry(edited.pathStroke!.path)?.commands).toEqual([
    { type: 'M', x: 0, y: 0 },
    { type: 'C', x1: 10, y1: 30, x2: 70, y2: 20, x: 80, y: 0 },
    { type: 'C', x1: 90, y1: -20, x2: 180, y2: 0, x: 180, y: 0 },
  ])
  expect(edited.path).toBeUndefined()
  expect(edited.id).toBe(source.id)
  expect(edited.type).toBe('pathStroke')
  expect(edited.transform).toEqual(source.transform)
  expect(edited.pathStroke!.stroke).toEqual(source.pathStroke!.stroke)
  expect(edited.pathStroke!.trim).toEqual(source.pathStroke!.trim)
  expect(getEditor().getScene().timelines).toEqual(scene.timelines)
  act(() => getEditor().undo())
  expect(getEditablePath(layer())!.anchors[2].x).toBe(160)
  act(() => getEditor().redo())
  expect(layer()).toEqual(edited)
})

it('splits the original segment and closes with a double click without introducing an extra point', () => {
  const { gesture, layer, getEditor } = fixture('M0 0 H120')
  expect(gesture(60, 0)).toBe(true)
  const beforeClose = layer()
  expect(getEditablePath(beforeClose)!.anchors).toHaveLength(3)
  expect(gesture(0, 0)).toBe(true)
  expect(gesture(0, 0)).toBe(true)
  const saved = getEditablePath(structuredClone(layer()))!
  expect(saved.closed).toBe(true)
  expect(saved.anchors).toHaveLength(3)
  act(() => getEditor().undo())
  expect(layer()).toEqual(beforeClose)
})

it('declines unsupported compound sources before starting a transaction', () => {
  const { gesture, layer, source, getEditor } = fixture('M0 0 L10 0 M0 10 L10 10')
  expect(gesture(40, 0)).toBe(false)
  expect(layer()).toEqual(source)
  expect(getEditor().isTransactionActive()).toBe(false)
})

it('closes a newly drawn path in one click and scopes point conversions and delete to its existing layer', () => {
  const { gesture, layer, getEditor, tool } = fixture('')
  gesture(0, 0)
  gesture(100, 0)
  gesture(100, 100)
  gesture(0, 0)
  expect(getEditablePath(layer())?.closed).toBe(true)
  act(() => tool().setMode('Edit'))
  gesture(100, 0)
  act(() => tool().changePoints('Smooth'))
  expect(getEditablePath(layer())!.anchors[1].outX).toBeGreaterThan(100)
  act(() => tool().changePoints('Remove'))
  expect(getEditablePath(layer())!.anchors).toHaveLength(2)
  act(() => getEditor().undo())
  expect(getEditablePath(layer())!.anchors).toHaveLength(3)
  expect(getEditor().getScene().layers).toHaveLength(1)
})
