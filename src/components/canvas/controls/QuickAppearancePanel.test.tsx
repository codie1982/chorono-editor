import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { expect, it, vi } from 'vitest'
import { newPathStrokeLayer, newTextLayer } from '@/lib/defaults'
import { measureTextLayout } from '@/lib/text/measureText'
import ColorInput from '@/components/inputs/ColorInput'
import ScrubInput from '@/components/inputs/ScrubInput'
import { selectionGeometry } from '../overlays/selectionGeometry'
import { QuickAppearancePanel } from './QuickAppearancePanel'

it('shares Path Stroke paint with Properties, preserving the path, trim, glow and any stale shape style', () => {
  const layer = newPathStrokeLayer()
  layer.style = { fill: { type: 'solid', color: '#3B82F6' }, stroke: { color: '#D23232', width: 15 } }
  const pathStroke = layer.pathStroke!
  pathStroke.stroke = { width: 18, color: '#000000', cap: 'round', glow: { color: '#FFEEDD', blur: 5 } }
  const onChange = vi.fn()
  const props = { assets: [], selectedStop: null, onSelectStop: vi.fn(), onChange }
  let tree!: ReactTestRenderer
  act(() => { tree = create(<QuickAppearancePanel layer={layer} {...props} />) })
  const [opacity, width] = tree.root.findAllByType(ScrubInput)
  expect(tree.root.findAllByType(ScrubInput).map(input => input.props.propertyPath)).toEqual(['opacity', 'pathStroke.stroke.width'])
  expect(width.props).toMatchObject({ value: 18, resetValue: 3, min: 0, step: 0.5 })
  const color = tree.root.findByType(ColorInput)
  expect(color.props).toMatchObject({ value: '#000000', propertyPath: 'pathStroke.stroke.color' })
  const cap = tree.root.findByType('select')
  expect(cap.props.value).toBe('round')
  act(() => {
    color.props.onChange('#FF7700')
    width.props.onChange(3.5)
    cap.props.onChange({ target: { value: 'square' } })
    opacity.props.onChange(0.4)
  })
  const stroke = pathStroke.stroke
  expect(stroke).toMatchObject({ color: '#000000', width: 18, cap: 'round' })
  const expected = [{ color: '#FF7700' }, { width: 3.5 }, { cap: 'square' }]
  expected.forEach((patch, index) => {
    expect(onChange.mock.calls[index][0]).toEqual({ ...layer, pathStroke: { ...pathStroke, stroke: { ...stroke, ...patch } } })
  })
  expect(onChange.mock.calls[3][0]).toEqual({ ...layer, opacity: 0.4 })
  const updated = { ...layer, pathStroke: { ...pathStroke, stroke: { ...stroke, width: 21, color: '#CCDDEE' } } }
  act(() => tree.update(<QuickAppearancePanel layer={updated} {...props} />))
  expect(width.props.value).toBe(21)
  expect(color.props.value).toBe('#CCDDEE')
  act(() => tree.unmount())
})

it('syncs the frame to the new font size on a Quick Appearance edit and repairs older stale bounds', () => {
  const text = newTextLayer()
  const onChange = vi.fn()
  let tree!: ReactTestRenderer
  act(() => { tree = create(<QuickAppearancePanel layer={text} assets={[]} selectedStop={null} onSelectStop={vi.fn()} onChange={onChange} />) })
  const field = tree.root.findAllByType(ScrubInput).find(input => input.props.fieldLabel === 'Font size')!
  act(() => field.props.onChange(130))
  const [changed] = onChange.mock.calls[0]
  expect(changed.text.fontSize).toBe(130)
  expect(changed.size).toEqual(measureTextLayout(changed.text))
  expect(changed.size.height).toBeGreaterThan(text.size!.height)
  const old = { ...changed, size: text.size }
  expect(selectionGeometry(old, new Map(), []).size).toEqual(changed.size)
  expect(old.size).toBe(text.size)
  act(() => tree.unmount())
})

it('commits multiline Quick text once and updates the selection bounds', () => {
  const layer = newTextLayer()
  const onChange = vi.fn()
  let tree!: ReactTestRenderer
  act(() => { tree = create(<QuickAppearancePanel layer={layer} assets={[]} selectedStop={null} onSelectStop={vi.fn()} onChange={onChange} />) })
  const text = tree.root.findByType('textarea')
  const value = 'First line\nSecond line\nThird line'
  act(() => text.props.onChange({ target: { value } }))
  expect(onChange).not.toHaveBeenCalled()
  act(() => text.props.onBlur())
  expect(onChange).toHaveBeenCalledTimes(1)
  const updated = onChange.mock.calls[0][0]
  expect(updated.text.value).toBe(value)
  expect(selectionGeometry(updated, new Map(), []).size).toEqual(measureTextLayout(updated.text))
  expect(updated.size.height).toBeGreaterThan(layer.size!.height)
  act(() => tree.unmount())
})
