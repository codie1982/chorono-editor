import { act, create } from 'react-test-renderer'
import { expect, it, vi } from 'vitest'
import { modelDefaults } from '@/lib/model3d/source/modelDefaults'
import { addSceneObject, cameraFromView } from '@/lib/model3d/source/modelSceneObjects'
import { modelWireChannels, type ModelWireConnection } from '@/lib/model3d/wiring/modelWireSource'
import { ModelWirePanel } from './ModelWirePanel'

it('keeps the contextual target and source after a rejected save', () => {
  const base = modelDefaults()
  const view = { ...base.camera, projection: 'perspective' as const, orthoHeight: 3 }
  const data = addSceneObject(addSceneObject(base, cameraFromView('a', view, 'Camera')), cameraFromView('b', view, 'Camera'))
  const source = 'model3d.sceneObjects.objectsById.a.position.x'
  const target = 'model3d.sceneObjects.objectsById.b.fov'
  const owner = modelWireChannels(data).find(channel => channel.path === source)!.groupKey
  const onSave = vi.fn<(connection: ModelWireConnection) => string | undefined>()
    .mockReturnValueOnce('This connection would form a cycle.')
  const tree = create(<ModelWirePanel data={data} targetHint={target} unavailableTargets={new Set()}
    onSave={onSave} onRemove={vi.fn()} />)
  const select = (label: string) => tree.root.findByProps({ 'aria-label': label })
  const submit = () => tree.root.findByType('form').props.onSubmit({ preventDefault: vi.fn() })
  try {
    expect(select('Wire target channel').props.value).toBe(target)
    act(() => { select('Wire source object').props.onChange({ target: { value: owner } }) })
    act(() => { select('Wire source channel').props.onChange({ target: { value: source } }) })
    act(submit)
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ source, target, multiplier: 1, offset: 0, enabled: true }))
    expect(tree.root.findByProps({ role: 'alert' }).props.children).toBe('This connection would form a cycle.')
    expect(select('Wire source channel').props.value).toBe(source)
    expect(select('Wire target channel').props.value).toBe(target)
    act(submit)
    expect(onSave).toHaveBeenCalledTimes(2)
    expect(tree.root.findByProps({ role: 'status' }).props.children).toBe('Wire added.')
  } finally { act(() => tree.unmount()) }
})
