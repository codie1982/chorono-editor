import { act, create } from 'react-test-renderer'
import { expect, it, vi } from 'vitest'
import { emptyScene } from '@/lib/defaults'
import { Depth25DViewportControls } from './Depth25DViewportControls'
import { Depth25DSettingsPopover } from './Depth25DSettingsPopover'

it('removes the entire depth popover when switching to Flat, then mounts it again in Perspective', () => {
  const scene = emptyScene()
  const props = { scene, overrides: new Map(), timeMs: 0, selectedLayerId: null, getScene: () => scene, dispatch: vi.fn(), setView: vi.fn() }
  const tree = create(<Depth25DViewportControls {...props} view="perspective" />)
  expect(tree.root.findAllByType(Depth25DSettingsPopover)).toHaveLength(1)
  act(() => tree.update(<Depth25DViewportControls {...props} view="flat2d" />))
  expect(tree.root.findAllByType(Depth25DSettingsPopover)).toHaveLength(0)
  expect(tree.root.findByProps({ 'aria-label': 'Viewport projection' }).props.value).toBe('flat2d')
  act(() => tree.update(<Depth25DViewportControls {...props} view="perspective" />))
  expect(tree.root.findByProps({ 'aria-label': '2.5D viewport settings' }).props['aria-expanded']).toBe(false)
  act(() => tree.unmount())
})
