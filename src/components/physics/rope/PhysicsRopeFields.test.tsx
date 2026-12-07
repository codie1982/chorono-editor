import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { expect, it, vi } from 'vitest'
import { newRectLayer } from '@/lib/defaults'
import { newPhysicsRope } from '@/lib/simulation/rope/PhysicsRopeAuthoring'
import { PhysicsRopeFields } from './PhysicsRopeFields'

it('commits only a concrete Layer pin and resets optional authored rest length', () => {
  const rope = { ...newPhysicsRope('rope', 'source', { x: 10, y: 20 }, { x: 80, y: 20 }), restLengthPx: 90 }
  const anchor = { ...newRectLayer(), id: 'anchor', name: 'Anchor' }
  const nested = { ...newRectLayer(), id: 'nested', parentId: anchor.id }
  const onChange = vi.fn(), onPickEndpoint = vi.fn()
  let view!: ReactTestRenderer
  act(() => { view = create(<PhysicsRopeFields rope={rope} layers={[anchor, nested]} disabled={false}
    onChange={onChange} onPickEndpoint={onPickEndpoint} />) })
  try {
    const find = (label: string) => view.root.findAllByType('select').find(item => item.props['aria-label'] === label)!
    act(() => find('End pin').props.onChange({ target: { value: 'layer' } }))
    expect(onChange).not.toHaveBeenCalled()
    expect(find('End pin layer').findAllByType('option').map(item => item.props.value)).toEqual(['', 'anchor'])
    act(() => find('End pin layer').props.onChange({ target: { value: 'anchor' } }))
    expect(onChange).toHaveBeenLastCalledWith({ ...rope, endPin: { kind: 'layer', layerId: 'anchor' } })
    const reset = view.root.findAllByType('button').find(item => item.children.includes('Use End-to-End Length'))!
    act(() => reset.props.onClick())
    expect(onChange).toHaveBeenLastCalledWith({ ...rope, restLengthPx: undefined })
  } finally { act(() => view.unmount()) }
})
