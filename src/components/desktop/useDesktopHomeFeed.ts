'use client'

import { useEffect, useState } from 'react'
import type { HomeFeed } from '@/lib/editor/home/feed'

/** Read public Home metadata without blocking local project actions. Aborting
 * on refresh or unmount prevents an older response from replacing the view. */
export function useDesktopHomeFeed() {
  const [request, setRequest] = useState(0)
  const [result, setResult] = useState<{ request: number; feed: HomeFeed | null }>()
  const [previous, setPrevious] = useState<HomeFeed>()
  useEffect(() => {
    const controller = new AbortController()
    const url = request ? '/api/editor/home?refresh=1' : '/api/editor/home'
    void fetch(url, { signal: controller.signal, cache: 'no-store' }).then(async response => {
      if (!response.ok) throw new Error('Home feed unavailable')
      const feed: HomeFeed = await response.json()
      if (!controller.signal.aborted) {
        setPrevious(feed)
        setResult({ request, feed })
      }
    }).catch(() => {
      if (!controller.signal.aborted) setResult({ request, feed: null })
    })
    return () => controller.abort()
  }, [request])
  return { feed: result?.feed ?? previous, loading: result?.request !== request,
    checked: request > 0 && result?.request === request, failed: result?.request === request && result.feed === null,
    refresh: () => setRequest(value => value + 1) }
}
