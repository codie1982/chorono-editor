'use client'

import { useEffect, useRef, useState, type RefObject } from 'react'

interface PreviewLoad {
  readonly label: string
  admit(signal: AbortSignal): void | Promise<void>
  cancel?(): void
}

/** Present Loading for at least one device frame before admission. Cancellation
 * invalidates work that has not committed and drops late async preload results. */
export function useGamePreviewLoading(viewport: RefObject<HTMLElement>) {
  const [load, setLoad] = useState<PreviewLoad>()
  const active = useRef<{ load: PreviewLoad; controller: AbortController }>()

  const queue = (request: PreviewLoad) => {
    if (active.current) return
    active.current = { load: request, controller: new AbortController() }
    setLoad(request)
  }
  const cancel = () => {
    const previous = active.current
    if (!previous) return
    active.current = undefined
    previous.controller.abort()
    previous.load.cancel?.()
    setLoad(undefined)
  }

  useEffect(() => {
    const current = active.current
    const view = viewport.current?.ownerDocument.defaultView
    if (!load || !current || !view) return
    let frame = view.requestAnimationFrame(() => {
      frame = view.requestAnimationFrame(async () => {
        try { if (!current.controller.signal.aborted) await load.admit(current.controller.signal) }
        finally {
          if (active.current === current) { active.current = undefined; setLoad(undefined) }
        }
      })
    })
    return () => { view.cancelAnimationFrame(frame); current.controller.abort() }
  }, [load, viewport])

  return { load, queue, cancel }
}
