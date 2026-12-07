'use client'

import { useEffect, useState } from 'react'
import { desktopRender, type DesktopRenderLiveFrame, type RenderScope } from '@/components/desktop/desktopRender'

type Preview = Omit<DesktopRenderLiveFrame, 'png'> & { jobId: string; url: string }

/** Poll only the selected running job. Discard stale replies and release each
 * browser URL when its frame is replaced, the job stops or the viewer unmounts. */
export function useLiveRenderFrame(scope: RenderScope, jobId?: string) {
  const [project, scene] = scope
  const [preview, setPreview] = useState<Preview>()
  useEffect(() => {
    setPreview(undefined)
    const api = desktopRender()
    if (!jobId || !api?.live) return
    let disposed = false, key: string | undefined, url: string | undefined, timer: ReturnType<typeof setTimeout>
    const poll = async () => {
      try {
        const frame = await api.live(project, scene, jobId, key)
        if (frame && !disposed) {
          const { png, ...metadata } = frame
          const previous = url
          key = frame.key
          url = URL.createObjectURL(new Blob([new Uint8Array(png)], { type: 'image/png' }))
          setPreview({ ...metadata, jobId, url })
          if (previous) URL.revokeObjectURL(previous)
        }
      } catch { /* Final frame polling remains available if a partial image is missing. */ }
      if (!disposed) timer = setTimeout(poll, 300)
    }
    void poll()
    return () => { disposed = true; clearTimeout(timer); if (url) URL.revokeObjectURL(url) }
  }, [project, scene, jobId])
  return preview?.jobId === jobId ? preview : undefined
}
