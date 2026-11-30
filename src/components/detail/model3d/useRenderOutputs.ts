import { useCallback, useEffect, useState } from 'react'
import { desktopRender, type DesktopRenderJob, type RenderScope } from '@/components/desktop/desktopRender'

/** Read an active scene's native queue. Retain the last report if a refresh
 * fails and discard stale replies on scene change or unmount. */
export function useRenderOutputs(scope?: RenderScope, active = true) {
  const [project, scene] = scope ?? []
  const [jobs, setJobs] = useState<DesktopRenderJob[]>([])
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const refresh = useCallback(() => scene ? desktopRender()!.list(project, scene) : Promise.resolve([]), [project, scene])
  useEffect(() => {
    if (!scene || !active) return
    let disposed = false
    let previous = ''
    let timer: ReturnType<typeof setTimeout>
    const poll = async () => {
      try {
        const result = await refresh()
        if (!disposed) {
          const next = JSON.stringify(result)
          if (previous !== next) { previous = next; setJobs(result) }
          setError('')
        }
      } catch (error) { if (!disposed) setError((error as Error).message) }
      finally { if (!disposed) setLoading(false) }
      if (!disposed) timer = setTimeout(poll, 850)
    }
    void poll()
    return () => { disposed = true; clearTimeout(timer) }
  }, [refresh, scene, active])
  return { jobs, error, loading }
}
