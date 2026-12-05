import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, expect, it, vi } from 'vitest'
import { DEFAULT_GAME_INPUT_MAP } from '@/lib/game/input/gameInputMap'
import { GameInputTest } from './GameInputTest'
import type { GameInputTestScope } from './useGameInputTest'

afterEach(() => vi.unstubAllGlobals())

/** Drive the actual GameInput with a deterministic browser clock and standard
 * controller reports. The render harness exposes focus and lifecycle calls. */
function mountTest(scope: GameInputTestScope) {
  let now = 0, next = 0
  const frames = new Map<number, FrameRequestCallback>()
  const windowHandlers = new Map<string, () => void>()
  const focus = vi.fn()
  const returnFocus = vi.fn()
  const getGamepads = vi.fn((): unknown[] => [])
  vi.stubGlobal('window', {
    performance: { now: () => now }, navigator: { getGamepads },
    requestAnimationFrame(callback: FrameRequestCallback) { frames.set(++next, callback); return next },
    cancelAnimationFrame(id: number) { frames.delete(id) },
    addEventListener(name: string, handler: () => void) { windowHandlers.set(name, handler) },
    removeEventListener(name: string) { windowHandlers.delete(name) },
  })
  vi.stubGlobal('document', { addEventListener() {}, removeEventListener() {}, hidden: false })
  let renderer!: ReactTestRenderer
  act(() => { renderer = create(<GameInputTest scope={scope} disabled={false} />, {
    createNodeMock(node) {
      if (node.props['aria-label'] === 'Input capture area') return { focus, closest: () => null }
      if (node.type === 'button') return { focus: returnFocus }
      return null
    },
  }) })
  const button = (name: string) => renderer.root.findAllByType('button')
    .find(item => item.props['aria-label'] === name || item.children.join('') === name)!
  const key = (kind: 'onKeyDown' | 'onKeyUp', code: string, value: string) => {
    const well = renderer.root.findByProps({ 'aria-label': 'Input capture area' })
    const target = {}
    const preventDefault = vi.fn()
    act(() => well.props[kind]({ code, key: value, nativeEvent: {}, target, currentTarget: target, preventDefault, stopPropagation() {} }))
    return preventDefault
  }
  const frame = (time: number) => act(() => {
    now = time
    const pending = Array.from(frames.values())
    frames.clear()
    pending.forEach(callback => callback(time))
  })
  return { renderer, frame, frames, focus, returnFocus, button, key, windowHandlers, getGamepads }
}

it('uses unapplied draft keys and displays a same-tick press and release with real sequence and clock', () => {
  const map = { ...DEFAULT_GAME_INPUT_MAP, keyboard: { ...DEFAULT_GAME_INPUT_MAP.keyboard, interact: ['KeyF'] } }
  const test = mountTest({ map, source: 'Draft', levelName: 'Yard', sideScroller: false })
  const { button, frame, key, renderer } = test
  try {
    expect(test.frames.size).toBe(0)
    act(() => button('Start Capture').props.onClick())
    expect(test.focus).toHaveBeenCalledOnce()
    expect(key('onKeyDown', 'KeyE', 'e')).not.toHaveBeenCalled()
    expect(key('onKeyDown', 'KeyF', 'f')).toHaveBeenCalledOnce()
    expect(key('onKeyUp', 'KeyF', 'f')).toHaveBeenCalledOnce()
    frame(17)
    const events = renderer.root.findAllByType('tr').filter(row => row.props['data-input-action'] === 'interact')
    expect(events.map(row => [row.props['data-input-tick'], row.props['data-input-phase'], row.props['data-input-sequence']]))
      .toEqual([[1, 'release', 2], [1, 'press', 1]])
    expect(events[0].findAllByType('td').map(cell => cell.children.join(''))).toContain('Keyboard · KeyF')
    expect(events[0].findAllByType('td').map(cell => cell.children.join(''))).toContain('Gameplay')
    expect(key('onKeyDown', 'Escape', 'Escape')).toHaveBeenCalledOnce()
    frame(34)
    const pause = renderer.root.findByProps({ 'data-input-action': 'pause' })
    expect(pause.props['data-input-tick']).toBe(1)
    expect(pause.findAllByType('td').map(cell => cell.children.join(''))).toContain('Transport')
    act(() => button('Stop Capture').props.onClick())
    expect(test.frames.size).toBe(0)
    expect(test.returnFocus).toHaveBeenCalledOnce()
    act(() => renderer.update(<GameInputTest scope={{ map, source: 'Saved', levelName: 'Bridge', sideScroller: true }} disabled={false} />))
    const caption = () => renderer.root.findAllByType('p').map(node => node.children.join(''))
    expect(caption()).toContain('Last capture · Draft controls · Yard · Top Down · 60 Hz')
    act(() => button('Clear Trace').props.onClick())
    expect(renderer.root.findAllByType('table')).toHaveLength(0)
    act(() => button('Start Capture').props.onClick())
    expect(caption()).toContain('Saved controls · Bridge · Side Scroller · 60 Hz')
  } finally { act(() => renderer.unmount()) }
})

it('shows raw and calibrated standard stick values and releases movement on host focus loss', () => {
  const map = { ...DEFAULT_GAME_INPUT_MAP, gamepad: { ...DEFAULT_GAME_INPUT_MAP.gamepad,
    stick: 'right' as const, deadZone: 0.2, sensitivity: 2, invertY: true } }
  const { button, frame, frames, getGamepads, renderer, windowHandlers } = mountTest({ map, source: 'Saved', sideScroller: false })
  const pad = { id: 'Verifier', index: 0, connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons: [] }
  getGamepads.mockImplementation(() => [pad])
  const values = () => renderer.root.findAllByType('dd').map(node => node.children.join(''))
  try {
    act(() => button('Start Capture').props.onClick())
    frame(17)
    pad.axes = [0.9, 0, 0, 0.4]
    frame(34)
    expect(getGamepads).toHaveBeenCalledTimes(2)
    expect(values()).toContain('0, 0.4')
    expect(values()).toContain('0, -0.5')
    expect(values()).toContain('Controller 1 · Standard mapping')
    expect(values()).toContain('Gamepad')
    act(() => windowHandlers.get('blur')?.())
    expect(frames.size).toBe(0)
    expect(values()[0]).toBe('0, 0')
    expect(renderer.root.findByProps({ role: 'status' }).children).toContain('Capture stopped after focus was lost.')
  } finally { act(() => renderer.unmount()) }
})
