'use client'

import { useEffect, useState } from 'react'
import { docsQueryLimit, type PublishedGuide } from '@/lib/editor/docs/search'

type Lookup = { term: string; guides: PublishedGuide[] | null }

/** Search after a typing pause without delaying local results. Closing the
 * panel or changing the query cancels the timer and pending request. */
export function usePublishedGuides(open: boolean, query: string) {
  const term = open ? query.trim() : ''
  const [lookup, setLookup] = useState<Lookup>()
  const enabled = term.length >= 2 && term.length <= docsQueryLimit
  useEffect(() => {
    setLookup(undefined)
    if (!enabled) return
    const controller = new AbortController()
    const timer = setTimeout(async () => {
      try {
        const response = await fetch('/api/editor/docs/search?' + new URLSearchParams({ q: term }), {
          signal: controller.signal, cache: 'no-store',
        })
        if (!response.ok) throw new Error('Documentation search is unavailable.')
        const result = await response.json()
        if (!Array.isArray(result?.guides)) throw new Error('Invalid documentation response.')
        if (!controller.signal.aborted) setLookup({ term, guides: result.guides })
      } catch {
        if (!controller.signal.aborted) setLookup({ term, guides: null })
      }
    }, 275)
    return () => { clearTimeout(timer); controller.abort() }
  }, [enabled, term])
  const current = lookup?.term === term ? lookup : undefined
  return { loading: enabled && !current, unavailable: current?.guides === null, guides: current?.guides ?? [] }
}
