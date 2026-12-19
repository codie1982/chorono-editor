import { createElement } from 'react'
import { act, create } from 'react-test-renderer'
import { expect, it, vi } from 'vitest'
import { useHomeNavigation } from './useHomeNavigation'

it('restores a filtered example, keyboard focus and scroll, dropping previous-account history', () => {
  const focus = vi.fn(), navigate = vi.fn()
  const node = { scrollTop: 220, querySelectorAll: () => [{ dataset: { homeCard: 'walk' }, focus }] }
  const ref = { current: node as unknown as HTMLElement }
  let nav!: ReturnType<typeof useHomeNavigation>
  function Home({ owner, preview }: { owner: string; preview: boolean }) {
    nav = useHomeNavigation(ref, owner, { tab: 'Examples', feed: 'News' }, preview, false, navigate)
    return null
  }
  const view = (owner: string, preview: boolean) => createElement(Home, { owner, preview })
  const tree = create(view('a', false))
  act(() => tree.update(view('a', false)))
  nav.gallery.current = { query: 'steps', collectionSlug: 'motion', page: 2 }
  nav.remember('walk')
  act(() => tree.update(view('a', true)))
  node.scrollTop = 0
  nav.gallery.current = undefined
  nav.back()
  act(() => tree.update(view('a', false)))
  expect(node.scrollTop).toBe(220)
  expect(nav.gallery.current).toMatchObject({ query: 'steps', page: 2 })
  expect(focus).toHaveBeenCalledOnce()
  nav.remember()
  act(() => tree.update(view('b', false)))
  nav.back()
  expect(navigate).toHaveBeenLastCalledWith(expect.objectContaining({ tab: 'Home' }))
  expect(nav.gallery.current).toBeUndefined()
  act(() => tree.unmount())
})
