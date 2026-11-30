import { useCallback, useEffect, useState } from 'react'
import { desktopRender, type DesktopRenderJob, type RenderScope } from '@/components/desktop/desktopRender'

/** Read an active scene's native queue. Retain the last report if a refresh
 * fails and discard stale replies on scene change or unmount. */
export function useRenderOutputs([project, scene]: RenderScope) {
  const [jobs, setJobs] = useState<DesktopRenderJob[]>([])
  const [error, setError] = useState('')
  const refresh = useCallback(() => desktopRender()!.list(project, scene), [project, scene])
  useEffect(() => {
    let disposed = false
    let timer: ReturnType<typeof setTimeout>
    const poll = async () => {
      try {
        const result = await refresh()
        if (!disposed) { setJobs(result); setError('') }
      } catch (error) { if (!disposed) setError((error as Error).message) }
      if (!disposed) timer = setTimeout(poll, 850)
    }
    void poll()
    return () => { disposed = true; clearTimeout(timer) }
  }, [refresh])
  return { jobs, error }
}
