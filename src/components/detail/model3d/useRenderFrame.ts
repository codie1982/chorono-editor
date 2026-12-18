import { useEffect, useState } from 'react'
import { desktopRender, type RenderScope } from '@/components/desktop/desktopRender'

/** Read one retained frame. The hook owns its temporary URL and ignores
 * late reads when the scene, job, frame or visibility changes. */
export function useRenderFrame([project, scene]: RenderScope, jobId: string | undefined, index: number, variant?: 'thumbnail' | import('@/lib/model3d/render/renderPasses').DataPass) {
  const [result, setResult] = useState<{ key: string; url?: string; error?: string }>()
  const key = jobId ? JSON.stringify([project, scene, jobId, index, variant]) : ''
  useEffect(() => {
    if (!jobId) return
    let disposed = false
    let url: string | undefined
    void desktopRender()!.frame(project, scene, jobId, index, variant).then(bytes => {
      if (disposed) return
      url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: 'image/png' }))
      setResult({ key, url })
    }).catch(error => { if (!disposed) setResult({ key, error: error.message }) })
    return () => {
      disposed = true
      if (url) URL.revokeObjectURL(url)
      setResult(current => current?.key === key ? undefined : current)
    }
  }, [project, scene, jobId, index, variant, key])
  return result?.key === key ? result : undefined
}
