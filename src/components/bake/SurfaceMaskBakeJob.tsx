'use client'

import { useState, useSyncExternalStore } from 'react'
import type { SurfaceMaskController } from '@/lib/mesh2d/surfaceMask/controller'
import { BakeJobStatusCard } from './BakeJobStatusCard'

/** Display the same candidate as the Inspector. Cancel/discard never change
 * the accepted playback asset, and Apply revalidates at the scene boundary. */
export function SurfaceMaskBakeJob({ controller }: { controller: SurfaceMaskController }) {
  const job = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot)
  const [error, setError] = useState('')
  if (!job) return null
  const active = job.status === 'queued' || job.status === 'running'
  return <section className="space-y-2" aria-label="Surface mask bake job">
    <BakeJobStatusCard snapshot={job} sourceLabel={job.source.ownerId}
      rangeLabel={job.preview ? `${job.preview.recipe.startMs}–${job.preview.recipe.endMs} ms` : undefined} />
    {error && <p role="alert" className="text-amber-300">{error}</p>}
    <div className="flex flex-wrap gap-2">
      {active ? <button type="button" className="rounded border border-slate-600 px-2 py-1" onClick={() => controller.cancel()}>Cancel surface mask</button>
        : <button type="button" className="rounded border border-slate-600 px-2 py-1" disabled={job.status === 'committing'}
          onClick={() => { controller.discard(); setError('') }}>Dismiss surface mask job</button>}
      {job.status === 'preview-ready' && <button type="button" className="rounded bg-blue-700 px-2 py-1"
        onClick={() => { setError(''); void controller.apply().catch(cause => setError(cause instanceof Error ? cause.message : String(cause))) }}>Apply prepared mask</button>}
    </div>
  </section>
}
