import { act, create } from 'react-test-renderer'
import { expect, it, vi } from 'vitest'
import { modelSelectionKey } from '@/lib/model3d/inspection/modelSelection'
import { addSceneObject, cameraFromView } from '@/lib/model3d/source/modelSceneObjects'
import { modelDefaults } from '@/lib/model3d/source/modelDefaults'
import { ModelSceneExplorer } from './ModelSceneExplorer'

it('reveals target rows, activates their own selection and protects the owner from row shortcuts', () => {
  const base = modelDefaults()
  const camera = cameraFromView('main', { ...base.camera, projection: 'perspective', orthoHeight: 3 }, 'Camera 1')
  const data = addSceneObject(base, camera)
  const selection = { instanceId: '@scene', nodeId: 'main' }
  const ownerKey = modelSelectionKey(selection), selectedKeys = new Set([ownerKey])
  const onSelect = vi.fn(), onSceneTargetSelect = vi.fn(), onDeleteSelected = vi.fn(), onOpenContextMenu = vi.fn()
  const explorer = (sceneTargetKey?: string) => <ModelSceneExplorer name="Demo" data={data} lookup={() => undefined}
    selectedKeys={selectedKeys} isolationActive={false} sceneTargetKey={sceneTargetKey}
    onSelect={onSelect} onSceneTargetSelect={onSceneTargetSelect} onDeleteSelected={onDeleteSelected} onOpenContextMenu={onOpenContextMenu}
    onSelectAll={vi.fn()} onRename={vi.fn()} onCancelRename={vi.fn()} onMaterial={vi.fn()} onToggleIsolation={vi.fn()}
    onChange={vi.fn()} onRemove={vi.fn()} />
  let renderer!: ReturnType<typeof create>
  act(() => { renderer = create(explorer()) })
  try {
    const body = () => renderer.root.findByProps({ 'data-scene-tree-row': 'camera:main' })
    const target = () => renderer.root.findByProps({ 'data-scene-target-owner': ownerKey })
    expect(body().props['aria-selected']).toBe(true)
    expect(renderer.root.findAllByProps({ 'data-scene-target-owner': ownerKey })).toHaveLength(0)

    act(() => { renderer.root.findByProps({ 'aria-label': 'Search 3D scene' }).props.onChange({ target: { value: 'Camera 1 Target' } }) })
    expect(target().props['aria-label']).toBe('Camera 1 Target')
    expect(target().props['aria-level']).toBe(body().props['aria-level'] + 1)
    act(() => { target().props.onClick({}) })
    expect(onSceneTargetSelect).toHaveBeenCalledExactlyOnceWith(ownerKey)
    expect(onSelect).not.toHaveBeenCalled()

    act(() => { renderer.root.findByProps({ 'aria-label': 'Search 3D scene' }).props.onChange({ target: { value: '' } }) })
    act(() => { renderer.update(explorer(ownerKey)) })
    expect(body().props['aria-expanded']).toBe(true)
    expect(body().props['aria-selected']).toBe(false)
    expect(target().props['aria-selected']).toBe(true)
    const event = { preventDefault: vi.fn(), stopPropagation: vi.fn() }
    act(() => { target().parent!.props.onContextMenu(event) })
    act(() => { target().props.onKeyDown({ ...event, key: 'ContextMenu' }) })
    act(() => { target().props.onKeyDown({ ...event, key: 'F2' }) })
    act(() => { renderer.root.findByProps({ role: 'tree' }).props.onKeyDown({ ...event, key: 'Delete' }) })
    expect(event.stopPropagation).toHaveBeenCalledTimes(3)
    expect(onOpenContextMenu).not.toHaveBeenCalled()
    expect(onDeleteSelected).not.toHaveBeenCalled()

    act(() => { body().props.onClick({}) })
    expect(onSelect).toHaveBeenCalledExactlyOnceWith(selection, 'replace')
  } finally { act(() => renderer.unmount()) }
})
