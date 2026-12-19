import { expect, it, vi } from 'vitest'
import { listenToViewMenu } from './viewMenuEvents'

it('captures the outside press in the owning document, protects overlays and releases both listeners', () => {
  const doc = { addEventListener: vi.fn(), removeEventListener: vi.fn() }
  const root = { ownerDocument: doc, contains: (item: unknown) => item === root }
  const close = vi.fn(), escape = vi.fn()
  const stop = listenToViewMenu(root as unknown as HTMLElement, close, escape)
  const [[type, pointer, capture], [, keyboard]] = doc.addEventListener.mock.calls
  expect([type, capture]).toEqual(['pointerdown', true])
  const press = (name: string) => {
    const event = { target: { closest: (selector: string) => selector.includes(name) },
      composedPath: () => name === 'inside' ? [root] : [], stopPropagation: vi.fn(), preventDefault: vi.fn() }
    pointer(event)
    return event
  }
  press('inside')
  press('dialog')
  expect(close).not.toHaveBeenCalled()
  expect(press('canvas-viewport').preventDefault).toHaveBeenCalled()
  expect(press('button').stopPropagation).not.toHaveBeenCalled()
  expect(close).toHaveBeenCalledTimes(2)
  keyboard({ key: 'Escape' })
  expect(escape).toHaveBeenCalledOnce()
  stop()
  expect(doc.removeEventListener.mock.calls).toEqual(doc.addEventListener.mock.calls)
})
