import React, { type PointerEvent as ReactPointerEvent } from 'react'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { expect, it, vi } from 'vitest'
import { shortcutRegistry } from '@/lib/shortcuts'
import { meshDragForModifiers, useModelMeshGesture, type ModelMeshInteraction } from './useModelMeshGesture'

const pointer = (target: EventTarget, type: string, x: number, y: number, buttons: number) => target.dispatchEvent(
  Object.assign(new Event(type), { pointerId: 7, clientX: x, clientY: y, buttons, button: 0, metaKey: true, isPrimary: true }),
)

it('resolves mesh chords from the registry without stealing camera and object contexts', () => {
  const cmd = { button: 0, metaKey: true, shiftKey: false, ctrlKey: false, altKey: false }
  const shift = { ...cmd, metaKey: false, shiftKey: true }
  expect(meshDragForModifiers('edge', cmd)).toBe('chamfer-edges')
  expect(meshDragForModifiers('edge', shift)).toBe('fillet-edges')
  expect(meshDragForModifiers('polygon', cmd)).toBe('bevel-face')
  expect(meshDragForModifiers('polygon', shift)).toBe('extrude-face')
  expect(meshDragForModifiers('edge', { ...cmd, metaKey: false, ctrlKey: true })).toBe('chamfer-edges')
  expect(meshDragForModifiers('polygon', { ...cmd, metaKey: false, ctrlKey: true, altKey: true })).toBeUndefined()
  expect(meshDragForModifiers('object', cmd)).toBeUndefined()
  expect(meshDragForModifiers('edge', { ...shift, button: 1 })).toBeUndefined()
  expect(meshDragForModifiers('polygon', { ...cmd, shiftKey: true })).toBeUndefined()
  const connect = { key: 'C', metaKey: false, shiftKey: true, ctrlKey: false, altKey: false } as KeyboardEvent
  expect(shortcutRegistry.resolve(connect, 'model3dEdge')).toBe('model3d.mesh.connect')
  expect(shortcutRegistry.resolve(connect, 'model3d')).toBe('model3d.nav.createCamera')
  expect(shortcutRegistry.resolve(connect, 'canvas')).not.toBe('model3d.mesh.connect')
})

it('uses one preview for bevel height and cap scale and leaves short clicks view-local', () => {
  const owner = new EventTarget(), canvas = Object.assign(new EventTarget(), { isConnected: true })
  let previewId: string | undefined
  const start = vi.fn(() => { previewId = 'bevel'; return true })
  const sample = vi.fn(), commit = vi.fn(() => { previewId = undefined }), cancel = vi.fn(), shortClick = vi.fn()
  const interaction: ModelMeshInteraction = { active: 'bevel-face', canStart: () => true, start, sample, commit, cancel,
    previewId: () => previewId, connect: () => false, adjustEdge: () => false }
  const event = { currentTarget: new EventTarget(), pointerId: 7, clientX: 0, clientY: 0, button: 0,
    preventDefault() {}, stopPropagation() {} } as unknown as ReactPointerEvent<Element>
  let controls!: ReturnType<typeof useModelMeshGesture>, tree!: ReactTestRenderer
  function Harness() { controls = useModelMeshGesture(interaction, true, 'scope'); return null }
  const begin = () => { controls.begin(event, canvas as unknown as Element, owner as unknown as Window, 'bevel-face', .01, shortClick, () => undefined) }
  act(() => { tree = create(<Harness />) })
  try {
    act(() => { begin(); pointer(owner, 'pointerup', 1, 0, 0) })
    expect(shortClick).toHaveBeenCalledTimes(1)
    expect(start).not.toHaveBeenCalled()
    act(() => { begin(); pointer(owner, 'pointermove', 0, -25, 1); pointer(owner, 'pointerup', 0, -25, 0) })
    expect(start).toHaveBeenCalledExactlyOnceWith('bevel-face')
    expect(sample).toHaveBeenLastCalledWith('bevel-face', { distance: .25 })
    expect(controls.phase).toBe('scale')
    expect(commit).not.toHaveBeenCalled()
    act(() => { pointer(canvas, 'pointermove', 40, -25, 0) })
    expect(sample).toHaveBeenLastCalledWith('bevel-face', { scale: Math.exp(.4) })
    act(() => { controls.finishScale({ ...event, clientX: 60 }) })
    expect(sample).toHaveBeenLastCalledWith('bevel-face', { scale: Math.exp(.6) })
    expect(commit).toHaveBeenCalledExactlyOnceWith('bevel-face')
    expect(controls.phase).toBeUndefined()
    expect(cancel).not.toHaveBeenCalled()

    act(() => { begin(); pointer(owner, 'pointermove', 0, -25, 1) })
    expect(controls.phase).toBe('height')
    // The shared keyboard handler can cancel or replace the lease before pointerup or a React render.
    act(() => { previewId = 'replacement'; pointer(owner, 'pointerup', 0, -50, 0) })
    expect(controls.phase).toBeUndefined()
    expect(sample).toHaveBeenLastCalledWith('bevel-face', { distance: .25 })
    expect(commit).toHaveBeenCalledTimes(1)
    expect(cancel).not.toHaveBeenCalled()
  } finally { act(() => tree.unmount()) }
})
