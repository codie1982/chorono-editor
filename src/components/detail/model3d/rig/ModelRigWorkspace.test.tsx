import { act, create } from 'react-test-renderer'
import { expect, it, vi } from 'vitest'
import ContextMenu from '@/components/ui/ContextMenu'
import { nativeBoneNodes } from '@/lib/model3d/modeling/organic/nativeRigState'
import { extendNativeSkeleton } from '@/lib/model3d/rig/nativeSkeletonAuthoring'
import { ModelRigSkeleton } from './ModelRigWorkspace'

it('offers Delete Bone only for authored rows and confirms deletion of a parent', () => {
  const bones = extendNativeSkeleton([], [
    { x: 0, y: 0, z: 0 }, { x: 0, y: 1, z: 0 }, { x: 0, y: 2, z: 0 },
  ])
  const [parent, child] = nativeBoneNodes({ bones })
  const original = { ...parent, id: 'n0', name: 'Imported root' }
  const remove = vi.fn()
  const confirm = vi.fn().mockReturnValueOnce(false).mockReturnValueOnce(true)
  const anchor = { closest: () => null, focus: vi.fn(), ownerDocument: { defaultView: { confirm } } }
  const event = { preventDefault: vi.fn(), stopPropagation: vi.fn(), currentTarget: anchor, clientX: 10, clientY: 20 }
  let renderer!: ReturnType<typeof create>
  act(() => { renderer = create(<ModelRigSkeleton nodes={[original, parent, child]} onSelect={vi.fn()}
    deletion={{ scope: 'rig', bones, remove }} />) })
  try {
    const row = (name: string) => renderer.root.findAllByType('button').find(button => button.props.children === name)!
    expect(row(original.name).props.onContextMenu).toBeUndefined()
    const deleteFrom = (name: string) => {
      act(() => row(name).props.onContextMenu(event))
      const menu = renderer.root.findByType(ContextMenu)
      expect(menu.props.items[0].label).toBe('Delete Bone')
      act(() => { menu.props.items[0].onSelect(); menu.props.onClose() })
    }
    deleteFrom(parent.name)
    expect(confirm).toHaveBeenLastCalledWith('Delete “Bone 1” and its 1 descendant bone?')
    expect(remove).not.toHaveBeenCalled()
    deleteFrom(parent.name)
    expect(remove).toHaveBeenLastCalledWith(parent.id)
    deleteFrom(child.name)
    expect(remove).toHaveBeenLastCalledWith(child.id)
    expect(confirm).toHaveBeenCalledTimes(2)
  } finally { act(() => renderer.unmount()) }
})
