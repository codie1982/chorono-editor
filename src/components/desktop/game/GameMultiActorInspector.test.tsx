import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { expect, it, vi } from 'vitest'
import type { GameProjectSourceV1, SceneEntity } from '@/lib/game/types'
import { GameMultiActorInspector } from './GameMultiActorInspector'
import type { GameSourceEdit } from './gameAuthoring'

/** Select one parent, its active child and an independent peer. */
function selection(peerX = 50) {
  const actor = (id: string, x: number, parentId?: string): SceneEntity => ({
    id, name: id, parentId, components: [], transform: { x, y: 4, rotation: 0, scaleX: 1, scaleY: 1 },
  })
  const entities = [actor('Parent', 10), actor('Child', 2, 'Parent'), actor('Peer', peerX)]
  const source: GameProjectSourceV1 = {
    version: 1, definitions: [], games: [{ id: 'game', name: 'Game', levelIds: ['level'], entryLevelId: 'level' }],
    levels: [{ id: 'level', name: 'Level', width: 200, height: 200, entities, spawns: [], exits: [] }],
  }
  return { source, level: source.levels[0], primary: entities[1], selectedIds: entities.map(actor => actor.id), disabled: false, focusHeading: false }
}

/** Address the actual shared text input rendered for the source field. */
function literal(renderer: ReactTestRenderer, label = 'X') {
  return renderer.root.findAllByType('input').find(input => input.props['aria-label'] === label)!.props
}

it('unifies a mixed literal equal to the active root value while preserving the child record', () => {
  const initial = selection()
  let committed = initial.source
  const onEdit: GameSourceEdit = vi.fn((_label, update) => { committed = update(committed); return true })
  let renderer!: ReactTestRenderer
  act(() => { renderer = create(<GameMultiActorInspector {...initial} onEdit={onEdit} />) })
  try {
    expect(literal(renderer)).toMatchObject({ value: '', placeholder: 'Mixed', 'aria-description': 'Mixed values' })
    expect(literal(renderer, 'Y').value).toBe('4')
    expect(renderer.root.findByProps({ 'data-game-transform-root-count': 2 })).toBeDefined()
    act(() => literal(renderer).onChange({ currentTarget: { value: '10' } }))
    act(() => literal(renderer).onBlur())
    expect(onEdit).toHaveBeenCalledTimes(1)
    const actors = committed.levels[0].entities
    expect(actors.map(actor => actor.transform.x)).toEqual([10, 2, 10])
    expect(actors[0]).toBe(initial.level.entities[0])
    expect(actors[1]).toBe(initial.level.entities[1])
  } finally { act(() => renderer.unmount()) }
})

it('discards a stale mixed draft even when the fallback and mixed status still match', () => {
  const initial = selection(), updated = selection(60)
  const onEdit = vi.fn()
  let renderer!: ReactTestRenderer
  act(() => { renderer = create(<GameMultiActorInspector {...initial} onEdit={onEdit} />) })
  try {
    act(() => literal(renderer).onChange({ currentTarget: { value: '22' } }))
    act(() => renderer.update(<GameMultiActorInspector {...updated} onEdit={onEdit} />))
    act(() => literal(renderer).onBlur())
    expect(literal(renderer)).toMatchObject({ value: '', placeholder: 'Mixed' })
    expect(onEdit).not.toHaveBeenCalled()
  } finally { act(() => renderer.unmount()) }
})

it('restores a rejected mixed literal and leaves an escaped draft idle', () => {
  const onEdit = vi.fn(() => false)
  let renderer!: ReactTestRenderer
  act(() => { renderer = create(<GameMultiActorInspector {...selection()} onEdit={onEdit} />) })
  try {
    act(() => literal(renderer).onChange({ currentTarget: { value: '99' } }))
    act(() => literal(renderer).onKeyDown({ key: 'Escape', nativeEvent: { isComposing: false },
      preventDefault() {}, stopPropagation() {}, currentTarget: { blur: () => literal(renderer).onBlur() } }))
    expect(literal(renderer).value).toBe('')
    expect(onEdit).not.toHaveBeenCalled()
    act(() => literal(renderer).onChange({ currentTarget: { value: '10' } }))
    act(() => literal(renderer).onBlur())
    expect(onEdit).toHaveBeenCalledTimes(1)
    expect(literal(renderer)).toMatchObject({ value: '', placeholder: 'Mixed' })
  } finally { act(() => renderer.unmount()) }
})

it('cancels a lost mixed scrub and commits one absolute value from the next release', () => {
  class Input {
    type = 'text'
    classList = { contains: () => true }
    ownerDocument = { activeElement: null, defaultView: { HTMLInputElement: Input } }
    captured = false
    setPointerCapture() { this.captured = true }
    hasPointerCapture() { return this.captured }
    releasePointerCapture() { this.captured = false }
  }
  const initial = selection()
  let committed = initial.source
  const onEdit: GameSourceEdit = vi.fn((_label, update) => { committed = update(committed); return true })
  let renderer!: ReactTestRenderer
  act(() => { renderer = create(<GameMultiActorInspector {...initial} onEdit={onEdit} />) })
  try {
    const node = new Input()
    const field = () => renderer.root.findAllByType('div').find(row => row.props.onPointerDownCapture
      && row.findAllByType('input').some(input => input.props['aria-label'] === 'X'))!.props
    const pointer = (clientX: number) => ({ currentTarget: node, target: node, pointerId: 3, button: 0, clientX, preventDefault() {} })
    const start = () => act(() => {
      field().onPointerDownCapture(pointer(0))
      literal(renderer).onPointerDown(pointer(0))
    })
    const move = (x: number) => act(() => literal(renderer).onPointerMove(pointer(x)))
    start()
    move(5)
    expect(literal(renderer).value).toBe('15')
    act(() => {
      node.releasePointerCapture()
      literal(renderer).onLostPointerCapture(pointer(5))
      field().onLostPointerCapture(pointer(5))
    })
    move(8)
    expect(literal(renderer).value).toBe('')
    expect(onEdit).not.toHaveBeenCalled()
    start()
    move(5)
    move(0)
    act(() => {
      field().onPointerUpCapture(pointer(0))
      literal(renderer).onPointerUp(pointer(0))
    })
    expect(onEdit).toHaveBeenCalledTimes(1)
    expect(committed.levels[0].entities.map(actor => actor.transform.x)).toEqual([10, 2, 10])
  } finally {
    act(() => renderer.unmount())
  }
})
