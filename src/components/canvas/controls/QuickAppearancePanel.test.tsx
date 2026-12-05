import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { expect, it, vi } from 'vitest'
import { newTextLayer } from '@/lib/defaults'
import { measureTextLayout } from '@/lib/text/measureText'
import ScrubInput from '@/components/inputs/ScrubInput'
import { selectionGeometry } from '../overlays/selectionGeometry'
import { QuickAppearancePanel } from './QuickAppearancePanel'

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
