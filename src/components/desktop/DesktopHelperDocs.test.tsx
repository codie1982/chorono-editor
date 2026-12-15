import React from 'react'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { DesktopHelperDocs } from './DesktopHelperDocs'

const response = () => Response.json({ guides: [{
  href: '/docs/animation/loops#preview', title: 'Animation', section: 'Loop playback', group: 'Playback', text: 'Preview your loop.',
}] })
let tree: ReactTestRenderer
const type = (value: string) => act(() => { tree.root.findByType('input').props.onChange({ target: { value } }) })
const wait = () => act(async () => { await vi.advanceTimersByTimeAsync(300) })
const link = () => new URL(tree.root.findByType('a').props.href)
beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('document', { activeElement: null })
  act(() => { tree = create(<DesktopHelperDocs open onClose={() => {}} />) })
})
afterEach(() => {
  act(() => { tree.unmount() })
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it('debounces requests and previews a published guide even without local matches', async () => {
  const fetcher = vi.fn(async () => response())
  vi.stubGlobal('fetch', fetcher)
  type('a')
  await wait()
  expect(fetcher).not.toHaveBeenCalled()
  type('fresh')
  type('fresh text')
  await wait()
  expect(fetcher).toHaveBeenCalledOnce()
  expect(tree.root.findByType('h3').children).toEqual(['Loop playback'])
  expect(link().pathname + link().hash).toBe('/docs/animation/loops#preview')
})

it('retains local selection during online lookup, offline failure and a stale response', async () => {
  let finish!: (value: Response) => void
  const pending = new Promise<Response>(resolve => { finish = resolve })
  const fetcher = vi.fn().mockReturnValueOnce(pending).mockRejectedValueOnce(new Error('offline'))
  vi.stubGlobal('fetch', fetcher)
  type('timeline')
  await wait()
  type('ignore backfacing')
  await wait()
  expect(fetcher.mock.calls[0][1].signal.aborted).toBe(true)
  await act(async () => { finish(response()) })
  expect(link().hash).toBe('#select-mesh-components')
  expect(JSON.stringify(tree.toJSON())).toContain('Online search unavailable')
  expect(JSON.stringify(tree.toJSON())).not.toContain('Preview your loop.')
})

it('does not replace a deliberate local choice when remote results arrive', async () => {
  vi.stubGlobal('fetch', async () => response())
  type('timeline')
  const button = tree.root.findAllByType('button').find(button => button.children[0] === 'Timeline')!
  act(() => { button.props.onClick() })
  await wait()
  expect(link().pathname).toBe('/docs/editor/timeline')
  expect(JSON.stringify(tree.toJSON())).toContain('Loop playback')
})
