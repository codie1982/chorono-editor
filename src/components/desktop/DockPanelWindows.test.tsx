import { expect, it, vi } from 'vitest'
import { dockWindowSections } from './DockPanelWindows'
import { makeRegistry } from '@/components/dock/registry'

it('marks background tabs and detached windows open and hides them with a single toggle', () => {
  const show = vi.fn(), hide = vi.fn(), closeWindow = vi.fn()
  const sections = dockWindowSections({
    registry: makeRegistry(['canvas','properties','hidden','floating'].map(id => ({ id, title: id, render: () => null }))),
    layout: { kind: 'leaf', panels: ['canvas','properties'], activeIndex: 0, id: 'main' },
    required: ['canvas'], show, hide, reset: vi.fn(),
    panels: { enabled: true, error: '', closeWindow, closeAll: vi.fn(), openWindow: vi.fn(),
      openWindows: [{ scope: 'graphics', id: 'floating', child: {} as Window, body: {} as HTMLElement }] },
  })
  const items = sections.flatMap(s => s.items).filter(item => item.checked !== undefined)
  expect(items.map(item => [item.label,item.checked])).toEqual([['properties',true], ['hidden',false], ['floating',true]])
  items.forEach(item => item.onSelect())
  expect(closeWindow).toHaveBeenCalledWith('floating')
  expect(hide.mock.calls).toEqual([['properties'],['floating']])
  expect(show).toHaveBeenCalledWith('hidden')
})
