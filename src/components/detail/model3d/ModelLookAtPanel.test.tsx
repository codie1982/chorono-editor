import { act, create } from 'react-test-renderer'
import { expect, it, vi } from 'vitest'
import { CheckboxControl, SelectControl } from '@/components/inputs/NativeFieldControls'
import ScrubInput from '@/components/inputs/ScrubInput'
import { modelDefaults } from '@/lib/model3d/source/modelDefaults'
import { modelSelectionKey } from '@/lib/model3d/inspection/modelSelection'
import { addSceneObject } from '@/lib/model3d/source/modelSceneObjects'
import { addPrimitive } from '@/lib/model3d/modeling/poly/primitiveSource'
import { linkModelLookAt } from '@/lib/model3d/links/modelLookAt'
import { lookAtWeightPath } from '@/lib/model3d/links/lookAtWeight'
import { ModelLookAtLauncher, ModelLookAtPanel } from './ModelLookAtPanel'
import { ModelWireFieldContext } from './ModelWireFieldContext'
import { ModelAnimationKeyProvider } from './ModelAnimationKeyContext'

const source = { instanceId: '@primitive', nodeId: 'eye' }
const target = { instanceId: '@scene', nodeId: 'focus' }
const path = lookAtWeightPath(source)

/** Use a native pivot so these panel tests do not need a renderer or an uploaded asset. */
function mount(driven = false) {
  const inventory = { revision: 'a'.repeat(64), nodes: [], clips: [], textures: [], textureColorSpaces: [], materials: {} }
  const base = addPrimitive(modelDefaults('mesh'), inventory, 'box', source.nodeId)
  const data = linkModelLookAt(addSceneObject(base, { id:target.nodeId, kind:'point', name:'Focus',
    position: { x: 0, y: 1, z: 1 } }), [source], target, '+Z')
  const open = vi.fn(), setKey = vi.fn(), changeWeight = vi.fn(), edit = vi.fn()
  const available = new Set([path]), drivenPaths = driven ? available : new Set<string>()
  const tree = create(<ModelWireFieldContext.Provider value={{ open, disabled:false, available, driven:drivenPaths }}>
    <ModelAnimationKeyProvider value={{ setKey, canKey:driven ? new Set() : available, keyed:new Set() }}>
      <ModelLookAtPanel data={data} sampled={data} selection={source} selections={[source]} disabled={false}
        protectedPaths={new Set()} driven={drivenPaths} lookup={() => undefined} select={vi.fn()} edit={edit} changeWeight={changeWeight} />
    </ModelAnimationKeyProvider>
  </ModelWireFieldContext.Provider>)
  return { tree, open, setKey, changeWeight, edit, data }
}

it('only requests the dock when the Inspector shortcut is used', () => {
  const onOpen = vi.fn()
  const tree = create(<ModelLookAtLauncher count={2} onOpen={onOpen} />)
  try {
    expect(tree.root.findAllByType('details')).toHaveLength(0)
    expect(tree.root.findAllByType(SelectControl)).toHaveLength(0)
    act(() => tree.root.findByType('button').props.onClick())
    expect(onOpen).toHaveBeenCalledOnce()
  } finally { act(() => tree.unmount()) }
})

it('stages shared controls and submits one edit with the chosen limits', () => {
  const { tree, edit, data } = mount()
  try {
    expect(tree.root.findAllByType(SelectControl)).toHaveLength(5)
    const toggles = tree.root.findAllByType(CheckboxControl)
    expect(toggles).toHaveLength(2)
    act(() => toggles[0].props.onChange({ target: { checked:true } }))
    const fields = tree.root.findAllByType(ScrubInput)
    expect(fields.map(n => n.props.fieldLabel)).toEqual(['Yaw ± (deg)', 'Pitch ± (deg)', 'Weight'])
    act(() => fields[0].props.onChange(8))
    expect(edit).not.toHaveBeenCalled()
    act(() => tree.root.findAllByType('button').find(b => b.children.includes('Update Look At'))!.props.onClick())
    expect(edit).toHaveBeenCalledOnce()
    expect(edit.mock.calls[0][1](data).lookAt.links[0].limits).toEqual({ yaw:8, pitch:25 })
  } finally { act(() => tree.unmount()) }
})

it('follows the saved axis and target across retarget, Undo and Redo without discarding failed edits', () => {
  const { tree, edit, data } = mount()
  const alternate = { ...target, nodeId: 'other' }
  const initial = addSceneObject(data, { id: 'other', name: 'Other', kind: 'point', position: { x: 1, y: 0, z: 0 } })
  const props = tree.root.findByType(ModelLookAtPanel).props as React.ComponentProps<typeof ModelLookAtPanel>
  const restore = (model: typeof initial) => act(() => tree.update(<ModelLookAtPanel {...props} data={model} sampled={model} />))
  const controls = () => tree.root.findAllByType(SelectControl)
  const submit = () => act(() => tree.root.findAllByType('button').find(b => b.children.includes('Update Look At'))!.props.onClick())
  const check = (ref: typeof target, axis: string) => {
    expect(controls()[1].props.value).toBe(modelSelectionKey(ref))
    expect(controls()[3].props.value).toBe(axis)
  }
  try {
    restore(initial)
    act(() => controls()[1].props.onChange({ target: { value: modelSelectionKey(alternate) } }))
    act(() => controls()[3].props.onChange({ target: { value: '-X' } }))
    edit.mockReturnValueOnce('Finish the current edit.')
    submit()
    check(alternate, '-X')
    submit()
    const saved = edit.mock.calls[1][1](initial)
    restore(saved)
    check(alternate, '-X')
    restore(initial)
    check(target, '+Z')
    restore(saved)
    check(alternate, '-X')
  } finally { act(() => tree.unmount()) }
})

it.each([false,true])('keeps the Wire shortcut available and respects key ownership with driven=%s', driven => {
  const { tree, open, setKey, changeWeight } = mount(driven)
  try {
    const weight = tree.root.findByType(ScrubInput)
    expect(!!weight.props.disabled).toBe(driven)
    const wire = tree.root.findByProps({ 'aria-label':'Wire Parameter for Weight' })
    expect(wire.props.disabled).toBe(false)
    act(() => wire.props.onClick())
    expect(open).toHaveBeenCalledWith(path)
    const keys = tree.root.findAllByProps({ 'aria-label':'Set key for eye weight' })
    expect(keys).toHaveLength(driven ? 0 : 1)
    if (!driven) {
      act(() => keys[0].props.onClick())
      act(() => weight.props.onChange(.4))
      expect(setKey).toHaveBeenCalledWith(path)
      expect(changeWeight).toHaveBeenCalledWith(path, .4)
    }
  } finally { act(() => tree.unmount()) }
})
