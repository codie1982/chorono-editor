import { act, create } from 'react-test-renderer'
import { it, expect, vi } from 'vitest'
import { CheckboxControl } from '@/components/inputs/NativeFieldControls'
import ScrubInput from '@/components/inputs/ScrubInput'
import { defaultCopySteps } from '@/lib/model3d/modeling/object-tools/repeatCopies'
import { ModelClonePanel } from './ModelClonePanel'

it('uses shared fields, counts only additions and keeps the dock usable across successive groups', () => {
  const props = {
    settings: { ...defaultCopySteps, count: 3 },
    capacity: 3,
    width: 2,
    imported: true,
    continuous: false,
    reference: false,
    update: vi.fn(),
    setContinuous: vi.fn(),
    onApply: vi.fn(),
    onClose: vi.fn(),
  }
  const tree = create(<ModelClonePanel {...props} />)
  try {
    const buttons = () => tree.root.findAllByType('button')
    const apply = () => buttons().find((b) => b.children.includes('Create copies'))!
    const fields = tree.root.findAllByType(ScrubInput)
    expect(fields).toHaveLength(8)
    expect(fields[0].props).toMatchObject({ min: 1, max: 3, integer: true, resetValue: 1 })
    act(() => fields[1].props.onChange(1.25))
    expect(props.update).toHaveBeenCalledWith({ ...props.settings, offset: { x: 1.25, y: 0, z: 0 } })
    act(() => tree.root.findByType(CheckboxControl).props.onChange({ currentTarget: { checked: true } }))
    expect(props.setContinuous).toHaveBeenCalledWith(true)
    expect(tree.root.findByProps({ role: 'status' }).children.join('')).toContain('6 new')
    act(() => apply().props.onClick())
    expect(props.onApply).toHaveBeenCalledTimes(1)
    expect(props.onClose).not.toHaveBeenCalled()
    act(() => tree.update(<ModelClonePanel {...props} capacity={2} />))
    expect(apply().props.disabled).toBe(true)
    act(() =>
      buttons()
        .find((b) => b.children.includes('Reset'))!
        .props.onClick(),
    )
    expect(props.update).toHaveBeenLastCalledWith(defaultCopySteps)
  } finally {
    act(() => tree.unmount())
  }
})
