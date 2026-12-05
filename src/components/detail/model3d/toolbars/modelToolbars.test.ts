import { describe, expect, it, vi } from 'vitest'
import { viewportToolbarDockEdge } from '@/components/desktop/viewportToolbarDockEdge'
import { mainModelToolbarId, ModelToolbarBindings, readMainModelToolbar, readModelToolbars } from './modelToolbars'

describe('3D toolbar preferences', () => {
  it('restores order and drops unknown or duplicate commands and toolbars', () => {
    const raw = { id: 'modeling', name: '  Modeling  ', edge: 'left', commands: ['snap', 'unknown', 'render', 'snap'] }
    expect(readModelToolbars(JSON.stringify([raw, raw, { ...raw, id: 'bad', edge: 'center' }, { ...raw, id: mainModelToolbarId }]))).toEqual([
      { id: 'modeling', name: 'Modeling', edge: 'left', commands: ['snap', 'render'] },
    ])
  })

  it('adds production commands to the built-in row for existing profiles and honors edited order', () => {
    expect(readMainModelToolbar(null)).toEqual(['selectAll', 'clear', 'clone', 'array', 'mirror', 'material', 'renderSettings', 'render'])
    expect(readMainModelToolbar('["render","move","unknown","render"]')).toEqual(['render', 'move'])
    expect(readMainModelToolbar('[]')).toEqual([])
  })

  it('retains the latest live callback and keeps a replacement pane registered', () => {
    const first = Symbol(), second = Symbol(), action = vi.fn(), stale = vi.fn(), updated = vi.fn(), store = new ModelToolbarBindings()
    store.subscribe(updated)
    store.publish(first, { move: { onSelect: stale } })
    store.publish(second, { move: { onSelect: action } })
    store.publish(first)
    store.get('move')?.onSelect()
    expect(action).toHaveBeenCalledOnce()
    expect(stale).not.toHaveBeenCalled()
    expect(updated).toHaveBeenCalledOnce()
    store.publish(second)
    expect(store.get('move')).toBeUndefined()
  })

  it('docks to all four perimeter edges with the same thresholds as 2D', () => {
    const bounds = { left: 20, right: 220, top: 40, bottom: 240 }, from = { x: 120, y: 130 }
    expect(viewportToolbarDockEdge(bounds, from, { x: 23, y: 120 })).toBe('left')
    expect(viewportToolbarDockEdge(bounds, from, { x: 218, y: 120 })).toBe('right')
    expect(viewportToolbarDockEdge(bounds, from, { x: 120, y: 43 })).toBe('top')
    expect(viewportToolbarDockEdge(bounds, from, { x: 120, y: 238 })).toBe('bottom')
    expect(viewportToolbarDockEdge(bounds, from, from)).toBeNull()
    expect(viewportToolbarDockEdge(bounds, from, { x: 120, y: 241 })).toBeNull()
  })
})
