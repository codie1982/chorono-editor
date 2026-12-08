import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { expect, it, vi } from 'vitest'
import type { EntityDefinition, GameAssemblyV1 } from '@/lib/game/types'
import { GameObjectWorkshop } from './GameObjectWorkshop'

const source: EntityDefinition = { id: 'door', name: 'Door', revision: 1, components: [] }

/** Drive the actual accessible labels and shared numeric input commit path. */
function workshopControls(renderer: ReactTestRenderer) {
  const button = (name: string) => renderer.root.findAllByType('button').find(item => item.children.join('') === name)!
  const click = (name: string) => act(() => button(name).props.onClick())
  const findSelect = (name: string) => renderer.root.findAllByType('label')
    .find(item => item.findAllByType('span').some(span => span.children.join('') === name))!.findByType('select')
  const choose = (label: string, value: string) => act(() => findSelect(label).props.onChange({ currentTarget: { value } }))
  const number = (label: string, value: number) => {
    const input = () => renderer.root.findByProps({ 'aria-label': label })
    act(() => input().props.onChange({ currentTarget: { value: String(value) } }))
    act(() => input().props.onBlur())
  }
  const add = (name: string) => {
    const input = renderer.root.findAllByType('input').find(item => item.props['data-workshop-member-name'] === true)!
    act(() => input.props.onChange({ currentTarget: { value: name } }))
    click('Add Member')
    return renderer.root.findAllByType('button').find(item => item.props['aria-label'] === name)!.props['data-workshop-member'] as string
  }
  return { add, button, click, choose, number }
}

it('builds a private three-member draft with a source Box and resolves the Ajar hinge before one Apply', () => {
  const onApply = vi.fn<(assembly: GameAssemblyV1) => string | undefined>(), onClose = vi.fn()
  let renderer!: ReactTestRenderer
  act(() => { renderer = create(<GameObjectWorkshop definition={source} compositions={[]} onApply={onApply} onClose={onClose} />) })
  try {
    const ui = workshopControls(renderer)
    expect(ui.button('Apply').props.disabled).toBe(true)
    const frame = ui.add('Frame')
    ui.number('Local X', 24)
    ui.number('Shape width', 8)
    ui.click('Add Box')
    expect(renderer.root.findByProps({ 'aria-label': 'Collider width' }).props.value).toBe('8')
    const leaf = ui.add('Leaf')
    ui.number('Local X', 50)
    ui.number('Shape width', 40)
    const handle = ui.add('Handle')
    ui.choose('Parent', leaf)
    ui.number('Local X', 12)
    ui.click('Parameters')
    ui.choose('Hinge Member', leaf)
    ui.number('Pivot X', -20)
    ui.click('Preview Setup')
    ui.choose('Initial Pose', 'ajar')
    const leafVisual = renderer.root.findByProps({ 'data-workshop-preview-member': leaf })
    expect(leafVisual.props['data-world-x']).toBeCloseTo(44.1421356)
    expect(leafVisual.props['data-world-y']).toBeCloseTo(14.1421356)
    const handleVisual = renderer.root.findByProps({ 'data-workshop-preview-member': handle })
    expect(handleVisual.props['data-world-x']).toBeCloseTo(52.627417)
    expect(handleVisual.props['data-world-y']).toBeCloseTo(22.627417)
    expect(renderer.root.findByProps({ 'data-workshop-preview-hinge': leaf }).props['data-world-x']).toBeCloseTo(30)
    ui.click('Colliders')
    expect(renderer.root.findByProps({ 'data-member-name': 'Frame', 'data-collider': 'boxCollider2d' }).props['data-world-width']).toBe(8)
    expect(onApply).not.toHaveBeenCalled()
    ui.click('Apply')
    expect(onApply).toHaveBeenCalledTimes(1)
    const committed = onApply.mock.calls[0][0]
    expect(committed.members).toMatchObject([{ id: frame, name: 'Frame' }, { id: leaf, name: 'Leaf', transform: { x: 50, y: 0 } },
      { id: handle, name: 'Handle', parentId: leaf }])
    expect(committed.members[0].components[1]).toMatchObject({ type: 'boxCollider2d', width: 8, height: 64 })
    expect(committed.hinge).toMatchObject({ memberId: leaf, pivot: { x: -20, y: 0 }, angleDegrees: 90, initialPose: 'ajar' })
    expect(source.assembly).toBeUndefined()
    expect(onClose).toHaveBeenCalledTimes(1)
  } finally { act(() => renderer.unmount()) }
})

it('retains a rejected draft and cancels it without publishing physics-only changes', () => {
  const existing: EntityDefinition = { ...source, assembly: { version: 1, members: [
    { id: 'frame', name: 'Frame', components: [], transform: { x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1 } },
  ] } }
  const onApply = vi.fn(() => 'A placed Actor still uses this member.'), onClose = vi.fn()
  let renderer!: ReactTestRenderer
  act(() => { renderer = create(<GameObjectWorkshop definition={existing} compositions={[]} onApply={onApply} onClose={onClose} />) })
  try {
    const ui = workshopControls(renderer)
    ui.click('Add Sensor')
    ui.number('Target priority', 4)
    expect(ui.button('Apply').props.disabled).toBe(false)
    ui.click('Apply')
    expect(renderer.root.findByProps({ role: 'alert' }).children.join('')).toContain('placed Actor')
    expect(renderer.root.findByProps({ 'aria-label': 'Target priority' }).props.value).toBe('4')
    expect(onClose).not.toHaveBeenCalled()
    ui.click('Cancel')
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(onApply).toHaveBeenCalledTimes(1)
    expect(existing.assembly?.members[0].components).toEqual([])
  } finally { act(() => renderer.unmount()) }
})

it('previews the chosen 2D composition and blocks Apply when the open revision changes', () => {
  const onApply = vi.fn(), onClose = vi.fn()
  const renderVisual = vi.fn(() => null)
  const props = { compositions: [{ id: 'other', name: 'Other', width: 20, height: 20 },
    { id: 'painting', name: 'Painting', width: 90, height: 32 }], renderVisual, onApply, onClose }
  let renderer!: ReactTestRenderer
  act(() => { renderer = create(<GameObjectWorkshop {...props} definition={source} />) })
  try {
    const ui = workshopControls(renderer)
    const member = ui.add('Panel')
    ui.choose('Source', 'visual2d')
    ui.choose('Composition', 'painting')
    expect(renderVisual).toHaveBeenLastCalledWith('painting', 0)
    expect(renderer.root.findByProps({ 'data-workshop-preview-member': member }).findByType('rect').props)
      .toMatchObject({ x: -45, y: -16, width: 90, height: 32 })
    act(() => renderer.update(<GameObjectWorkshop {...props} definition={{ ...source, revision: 2 }} />))
    expect(ui.button('Apply').props.disabled).toBe(true)
    expect(renderer.root.findByProps({ role: 'alert' }).children.join('')).toContain('Object Definition changed')
    expect(onApply).not.toHaveBeenCalled()
  } finally { act(() => renderer.unmount()) }
})
