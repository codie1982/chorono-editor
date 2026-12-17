import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react'

export interface GalleryPosition { query: string; collectionSlug: string; page: number }
interface Location { tab: string; project?: string; feed: string }
interface Entry extends Location { scroll: number; focus?: string; gallery?: GalleryPosition }

/** Home history belongs to the mounted account. Only view state is captured.
 * Restore after async cards arrive, without moving focus after the user leaves.
 * Neither navigation nor preview dismissal invokes editor history. */
export function useHomeNavigation(content: RefObject<HTMLElement>, owner: string | undefined, route: Location,
  preview: boolean, blocked: boolean, navigate: (entry: Location) => void) {
  const history = useRef<Entry[]>([])
  const pending = useRef<Entry>()
  const gallery = useRef<GalleryPosition>()
  const account = useRef(owner)
  useLayoutEffect(() => {
    if (owner === account.current) return
    account.current = owner
    history.current = []
    pending.current = undefined
    gallery.current = undefined
  }, [owner])

  const remember = (focus?: string) => {
    history.current.push({ ...route, gallery: gallery.current, scroll: content.current?.scrollTop ?? 0, focus })
    if (history.current.length > 40) history.current.shift()
    pending.current = undefined
  }
  const back = () => {
    const entry = history.current.pop() ?? { tab: 'Home', scroll: 0, feed: 'News' }
    pending.current = entry
    gallery.current = entry.gallery
    navigate(entry)
  }
  useLayoutEffect(() => {
    const root = content.current, entry = pending.current
    if (!root || !entry) return
    pending.current = undefined
    const restore = () => {
      const node = entry.focus && Array.from(root.querySelectorAll<HTMLElement>('[data-home-card]'))
        .find(el => el.dataset.homeCard === entry.focus)
      root.scrollTop = entry.scroll
      if (node) node.focus({ preventScroll: true })
      return (!entry.focus || !!node) && Math.abs(root.scrollTop - entry.scroll) < 1
    }
    if (restore() || typeof MutationObserver === 'undefined') return
    const observer = new MutationObserver(() => { if (restore()) stop() })
    const stop = () => {
      observer.disconnect()
      clearTimeout(timer)
      for (const event of ['pointerdown', 'wheel', 'keydown']) root.removeEventListener(event, stop, true)
    }
    const timer = setTimeout(stop, 4000)
    for (const event of ['pointerdown', 'wheel', 'keydown']) root.addEventListener(event, stop, true)
    observer.observe(root, { subtree: true, childList: true })
    return stop
  }, [route.tab, route.project, route.feed, preview, owner, content])

  useEffect(() => {
    const doc = content.current?.ownerDocument
    if (!doc || blocked || (route.tab === 'Home' && !preview)) return
    const handle = (event: KeyboardEvent | MouseEvent) => {
      if (event.defaultPrevented || doc.querySelector('dialog[open]')) return
      if ((event.target as Element | null)?.closest?.('input, textarea, select, [contenteditable="true"]')) return
      if ('key' in event ? event.repeat || !(event.key === 'BrowserBack' ||
        event.altKey && event.key === 'ArrowLeft' || event.metaKey && event.key === '[') : event.button !== 3) return
      event.preventDefault()
      event.stopPropagation()
      back()
    }
    doc.addEventListener('keydown', handle, true)
    doc.addEventListener('mouseup', handle, true)
    return () => {
      doc.removeEventListener('keydown', handle, true)
      doc.removeEventListener('mouseup', handle, true)
    }
  })
  return { remember, back, gallery, clear: () => { history.current = []; gallery.current = undefined } }
}
