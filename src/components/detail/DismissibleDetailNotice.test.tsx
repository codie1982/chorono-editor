import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { DismissibleDetailNotice } from './DismissibleDetailNotice'

let renderer: ReactTestRenderer | undefined
beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('window', { setTimeout, clearTimeout })
})
afterEach(() => {
  act(() => renderer?.unmount())
  renderer = undefined
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

it('dismisses the visible warning at five seconds and gives a newer warning its own timer', () => {
  const dismiss = vi.fn()
  act(() => { renderer = create(<DismissibleDetailNotice message="First warning" onDismiss={dismiss} />) })
  act(() => { vi.advanceTimersByTime(1000) })
  act(() => renderer?.update(<DismissibleDetailNotice message="New warning" onDismiss={dismiss} />))
  act(() => { vi.advanceTimersByTime(4999) })
  expect(dismiss).not.toHaveBeenCalled()
  act(() => { vi.advanceTimersByTime(1) })
  expect(dismiss).toHaveBeenCalledOnce()
})

it('exposes the immediate close action and clears the pending timer on unmount', () => {
  const dismiss = vi.fn(() => renderer?.unmount())
  act(() => { renderer = create(<DismissibleDetailNotice message="Warning" onDismiss={dismiss} />) })
  const button = renderer?.root.findByProps({ 'aria-label': 'Dismiss modeling warning' })
  act(() => button?.props.onClick())
  act(() => { vi.advanceTimersByTime(5000) })
  expect(dismiss).toHaveBeenCalledOnce()
})
