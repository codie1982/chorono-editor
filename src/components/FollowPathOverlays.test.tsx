import { useState } from 'react'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, expect, it, vi } from 'vitest'
import { useEditorState } from '@/app/hooks/useEditorState'
import { emptyScene, newCircleLayer, newMotionPathLayer, newPathStrokeLayer, newTimeline } from '@/lib/defaults'
import type { ChronoScene } from '@/lib/types'
import { resolveLayerWorldMatrix } from '@/lib/geometry/resolveLayerWorldMatrix'
import MotionPathOverlay from './MotionPathOverlay'
import PathGuideOverlay from './PathGuideOverlay'
import PathEditOverlay from './PathEditOverlay'

let tree: ReactTestRenderer
afterEach(() => { act(() => tree?.unmount()) })

/** The follower and an unrelated motion guide share the same viewport. */
function fixture(): ChronoScene {
  const scene = emptyScene(), guide = newMotionPathLayer(), other = newMotionPathLayer(), circle = newCircleLayer()
  guide.id = 'route'
  other.id = 'other'
  guide.path = { closed: false, anchors: [{ x: 0, y: 0, outX: 40, outY: 90 }, { x: 160, y: 10 }] }
  other.path = { closed: false, anchors: [{ x: 10, y: 200 }, { x: 300, y: 200 }] }
  circle.followPath = { pathLayerId: guide.id, perpendicularOffset: 20 }
  scene.layers = [circle, guide, other]
  scene.timelines = [{ ...newTimeline(), layerIds: [circle.id], tracks: [{
    target: `layers.${circle.id}.followPath.progress`,
    keyframes: [{ id: 'start', timeMs: 0, value: 0, easing: { type: 'linear' } },
      { id: 'end', timeMs: 1000, value: 1, easing: { type: 'linear' } }],
  }] }]
  return scene
}

/** Share only a temporary viewport preference, never a modified scene. */
function Viewport({ source, mode }: { source: ChronoScene; mode: 'off' | 'select' | 'hidden' }) {
  const editor = useEditorState(source)
  const [previewed, setPreviewed] = useState<string | null>(null)
  return <>
    {mode !== 'hidden' && <MotionPathOverlay scene={source} layer={source.layers[0]} editor={editor} mode={mode}
      zoom={0.41} currentTimeMs={860} timelineId={source.timelines[0].id} compositionWidth={source.composition.width}
      showPassivePath interactionDisabled onFollowPathPreviewChange={setPreviewed} />}
    <PathGuideOverlay scene={source} timeMs={860} zoom={0.41} pathPickMode={null}
      hoveredPickPathId={null} previewedSourceId={previewed} />
  </>
}

it('keeps the moving trajectory and only hides its source until the overlay closes', () => {
  const scene = fixture(), before = structuredClone(scene)
  act(() => { tree = create(<Viewport source={scene} mode="off" />) })
  expect(tree.root.findAllByType('polyline')).toHaveLength(1)
  expect(tree.root.findAllByProps({ 'data-motion-path': 'route' })).toHaveLength(0)
  expect(tree.root.findAllByProps({ 'data-motion-path': 'other' })).toHaveLength(1)
  act(() => tree.update(<Viewport source={scene} mode="select" />))
  expect(tree.root.findAllByType('polyline')).toHaveLength(1)
  expect(tree.root.findAllByProps({ 'data-motion-path': 'route' })).toHaveLength(0)
  act(() => tree.update(<Viewport source={scene} mode="hidden" />))
  expect(tree.root.findAllByType('polyline')).toHaveLength(0)
  expect(tree.root.findAllByProps({ 'data-motion-path': 'route' })).toHaveLength(1)
  expect(scene).toEqual(before)
})

it('keeps the source visible for a stationary follower in passive and active modes', () => {
  const scene = fixture()
  scene.timelines[0].tracks = []
  act(() => { tree = create(<Viewport source={scene} mode="off" />) })
  expect(tree.root.findAllByType('polyline')).toHaveLength(0)
  expect(tree.root.findAllByProps({ 'data-motion-path': 'route' })).toHaveLength(1)
  act(() => tree.update(<Viewport source={scene} mode="select" />))
  expect(tree.root.findAllByProps({ 'data-motion-path': 'route' })).toHaveLength(1)
})

it('shows the complete trimmed contour once when editing either visual or guide strokes', () => {
  const source = newPathStrokeLayer()
  source.pathStroke!.path = { shapeType: 'custom', customPath: 'M0 0 C60 0 10 20 100 50' }
  source.pathStroke!.trim.mode = 'movingSegment'
  const scene = { ...emptyScene(), layers: [source] }
  const view = () => <>
    <PathGuideOverlay scene={scene} zoom={.5} timeMs={0} hoveredPickPathId={null} pathPickMode={null} />
    <PathEditOverlay layer={source} zoom={.5} worldMatrix={resolveLayerWorldMatrix(source, scene)} />
  </>
  act(() => { tree = create(view()) })
  expect(tree.root.findByProps({ 'data-pen-contour': source.id }).props.d).toBe(source.pathStroke!.path.customPath)
  expect(tree.root.findAllByType('path')).toHaveLength(1)
  expect(tree.root.findAllByType('rect')).toHaveLength(2)
  source.pathRole = 'motion'
  act(() => tree.update(view()))
  expect(tree.root.findAllByProps({ 'data-motion-path': source.id })).toHaveLength(1)
  expect(tree.root.findAllByType('path')).toHaveLength(1)
  expect(tree.root.findAllByType('rect')).toHaveLength(2)
})

it('offers continuous path picking across guide gaps, including Path Stroke, without mutating the source', () => {
  const scene = fixture(), stroke = newPathStrokeLayer(), assign = vi.fn()
  stroke.pathStroke!.path = { shapeType: 'custom', customPath: 'M0 0 C60 0 10 20 100 50' }
  scene.layers.push(stroke)
  const before = structuredClone(scene)
  act(() => { tree = create(<PathGuideOverlay scene={scene} timeMs={0} zoom={0.41} hoveredPickPathId={null}
    pathPickMode={{ targetLayerId: scene.layers[0].id }} previewedSourceId="route" onAssignPath={assign} />) })
  expect(tree.root.findAllByProps({ 'data-motion-path-hit': 'route' })).toHaveLength(1)
  const hit = tree.root.findByProps({ 'data-motion-path-hit': stroke.id })
  expect(hit.props.d).toEqual(tree.root.findByProps({ 'data-motion-path': stroke.id }).props.d)
  expect(hit.props.strokeDasharray).toBeUndefined()
  expect(hit.props.vectorEffect).toBe('non-scaling-stroke')
  expect(hit.props.strokeWidth).toBeGreaterThanOrEqual(12)
  act(() => hit.props.onPointerDown({ button: 0, stopPropagation: vi.fn() }))
  expect(assign).toHaveBeenCalledWith(stroke.id)
  expect(scene).toEqual(before)
})
