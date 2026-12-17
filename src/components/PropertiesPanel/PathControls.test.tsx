import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, expect, it, vi } from 'vitest'
import { newBezierPathLayer, newCircleLayer, newPathStrokeLayer, newSplineLayerFromPrimitive } from '@/lib/defaults'
import { FollowPathControls } from './FollowPathControls'
import { PathControls } from './PathControls'
import ScrubInput from '../inputs/ScrubInput'
import { CheckboxControl } from '../inputs/NativeFieldControls'

let tree: ReactTestRenderer
afterEach(() => act(() => tree?.unmount()))

it('offers paths, splines and Path Stroke without offering the target or a malformed SVG', () => {
  const guide = newBezierPathLayer(), stroke = newPathStrokeLayer(), broken = newPathStrokeLayer()
  broken.pathStroke!.path = { shapeType: 'custom', customPath: 'M 0 0 L' }
  const spline = newSplineLayerFromPrimitive('line', { x1: 0, y1: 0, x2: 80, y2: 0 })!
  guide.path!.anchors = [{ x: 0, y: 0 }, { x: 80, y: 0 }]
  const layer = newPathStrokeLayer(), onAssign = vi.fn(), onChange = vi.fn()
  act(() => { tree = create(<FollowPathControls layer={layer} layers={[layer, guide, stroke, broken, spline]}
    onChange={onChange} onAssign={onAssign} />) })
  expect(tree.root.findAllByType('option').map(item => item.props.value)).toEqual(['', guide.id, stroke.id, spline.id])
  tree.root.findByType('select').props.onChange({ currentTarget: { value: stroke.id } })
  expect(onAssign).toHaveBeenCalledWith(layer.id, stroke.id)
  expect(onChange).not.toHaveBeenCalled()
})

it('updates only the edited offset or direction without changing old attachment until requested', () => {
  const layer = newCircleLayer(), guide = newPathStrokeLayer(), onChange = vi.fn()
  const original = { pathLayerId: guide.id, progress: 0.6, offsetX: -12, offsetY: 2 }
  layer.followPath = original
  act(() => { tree = create(<FollowPathControls layer={layer} layers={[layer, guide]} onChange={onChange} />) })
  const fields = tree.root.findAllByType(ScrubInput)
  fields.find(node => node.props.propertyPath === 'followPath.offsetY')!.props.onChange(-91)
  expect(onChange).toHaveBeenLastCalledWith({ ...original, offsetY: -91 })
  tree.root.findAllByType(CheckboxControl)[1].props.onChange({ currentTarget: { checked: true } })
  expect(onChange).toHaveBeenLastCalledWith({ ...original, orientToNormal: true, orientToPath: true })
  tree.root.findAllByType('button').find(node => node.children.includes('Align pivot to path'))!.props.onClick()
  expect(onChange).toHaveBeenLastCalledWith({ ...original, attachment: 'pivot' })
  expect(layer.followPath).toBe(original)
})

it('starts a custom stroke on the empty layer and leaves a drawn contour intact', () => {
  const layer = newBezierPathLayer(), onEdit = vi.fn(), onChange = vi.fn()
  act(() => { tree = create(<PathControls layer={layer} editing onEdit={onEdit} onChange={onChange} />) })
  tree.root.findByType('select').props.onChange({ currentTarget: { value: 'custom' } })
  expect(onChange.mock.calls[0][0]).toMatchObject({ id: layer.id, type: 'pathStroke', transform: layer.transform,
    pathStroke: { path: { shapeType: 'custom' }, stroke: { color: layer.style!.stroke!.color } } })
  expect(onEdit).toHaveBeenCalledWith(true)
  const drawn = { ...layer, path: { closed: false, anchors: [{ x: 20, y: 10 }] } }
  act(() => tree.update(<PathControls layer={drawn} onEdit={onEdit} onChange={onChange} />))
  expect(tree.root.findAllByType('select')).toHaveLength(0)
  tree.root.findByType(CheckboxControl).props.onChange({ currentTarget: { checked: true } })
  expect(onChange).toHaveBeenLastCalledWith({ ...drawn, pathRole: 'motion' })
})

it('keeps the current guide while picking or drawing and only unlinks explicitly', () => {
  const layer = newCircleLayer(), guide = newPathStrokeLayer()
  layer.followPath = { pathLayerId: guide.id, progress: .35, attachment: 'pivot' }
  const onPick = vi.fn(), onDraw = vi.fn(), onChange = vi.fn(), onEdit = vi.fn()
  act(() => { tree = create(<FollowPathControls layer={layer} layers={[guide, layer]}
    onPick={onPick} onDraw={onDraw} onChange={onChange} onEdit={onEdit} />) })
  const click = (name: string) => tree.root.findAllByType('button').find(node => node.children.includes(name))!.props.onClick()
  tree.root.findByProps({ 'aria-label': 'Pick motion path on canvas' }).props.onClick()
  click('Draw New Path')
  click('Edit Path')
  expect(onPick).toHaveBeenCalledWith(layer.id)
  expect(onDraw).toHaveBeenCalledWith(layer.id)
  expect(onEdit).toHaveBeenCalledWith(guide.id)
  expect(onChange).not.toHaveBeenCalled()
  click('Unlink')
  expect(onChange).toHaveBeenCalledWith(undefined)
})
