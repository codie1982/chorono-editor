'use client'

import { useEffect, useRef, useState } from 'react'
import type { ChronoScene } from '@/lib/types'
import type { UvPoint } from '@/lib/model3d/uv/modelUvChannels'
import type { UvTopology } from '@/lib/model3d/uv/uvTopology'
import type { UvQualityReport } from '@/lib/model3d/uv/quality/inspectUvQuality'
import type { UvPackingSource } from '@/lib/model3d/uv/pack/uvPackingSource'
import { uvSolverWorker } from '@/lib/model3d/uv/UvSolverWorkerClient'

interface UvQualitySource {
  readonly scope: string
  readonly basis: ChronoScene
  readonly topology?: UvTopology
  readonly selected: ReadonlySet<string>
  readonly resolution?: UvPoint
  readonly physical: boolean
  readonly packing?: UvPackingSource
}

interface QualityState {
  readonly source: UvQualitySource
  readonly report?: UvQualityReport
  readonly error?: string
  readonly pending?: boolean
}

/** Race-safe read-only measurement. Source revisions, selections and texture
 * size changes dispose old workers and hide their results immediately. */
export function useModelUvQuality(source: UvQualitySource, world: () => readonly number[] | undefined) {
  const [state, setState] = useState<QualityState>()
  const active = useRef<{ source: UvQualitySource; controller: AbortController }>()
  const latest = useRef(source)
  latest.current = source
  const { scope, topology, selected, resolution, basis, physical, packing } = source
  useEffect(() => {
    const job = active.current
    if (job && !sameQualitySource(job.source, source)) {
      job.controller.abort()
      active.current = undefined
    }
  }, [scope, topology, selected, resolution, basis, physical, packing])
  useEffect(() => () => active.current?.controller.abort(), [])

  /** Discard the report and cancel an optional in-progress read. */
  const clear = () => {
    active.current?.controller.abort()
    active.current = undefined
    setState(undefined)
  }

  /** Measure the current captured mesh or selection in the UV worker. */
  const analyze = async (anisotropyLimit: number, targetDensity?: number) => {
    if (!topology) return
    clear()
    const job = { source, controller: new AbortController() }
    active.current = job
    setState({ source, pending: true })
    try {
      const response = await uvSolverWorker.execute({ kind: 'inspect', request: {
        topology, faceIds: Array.from(selected), resolution: resolution ?? [1024, 1024], world: world(),
        targetDensity, anisotropyLimit, physical, packing,
      } }, job.controller.signal)
      if (active.current !== job || !sameQualitySource(job.source, latest.current)) return
      if (response.kind !== 'inspect') throw new Error('The UV worker returned an edit instead of a measurement.')
      setState({ source, report: response.report })
    } catch (error) {
      if (active.current === job && !job.controller.signal.aborted)
        setState({ source, error: error instanceof Error ? error.message : String(error) })
    } finally {
      if (active.current === job) active.current = undefined
    }
  }
  return { state: state && sameQualitySource(state.source, source) ? state : undefined, analyze, clear, packing }
}

/** Identity comparison deliberately binds to the retained topology snapshot. */
function sameQualitySource(a: UvQualitySource, b: UvQualitySource): boolean {
  return a.scope === b.scope && a.basis === b.basis && a.topology === b.topology && a.selected === b.selected
    && a.resolution === b.resolution && a.physical === b.physical && a.packing === b.packing
}
