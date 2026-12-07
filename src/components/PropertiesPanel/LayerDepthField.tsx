'use client'

import { useEffect, useState } from 'react'
import ScrubInput from '@/components/inputs/ScrubInput'
import { makeConfigureDepth25DCmd } from '@/lib/editor/depth25d/Depth25DActions'
import type { EditorCommand } from '@/lib/editor/commands-keyframe'
import type { ChronoScene } from '@/lib/types'
import type { Depth25DLayerZRange } from '@/lib/depth25d/types'

const action = 'rounded border border-slate-600 px-2 py-1 text-xs hover:bg-slate-700 focus-visible:outline focus-visible:outline-sky-300 disabled:opacity-40'

/** Perspective-only local Z draft in composition pixels. Apply writes source
 * depth and Key writes a native key at the supplied timeline-local time. */
export function LayerDepthField({ layerId, value, range, timelineId, timeMs, getScene, dispatch, disabled }: {
  layerId: string; value: number; range: Depth25DLayerZRange; timelineId?: string; timeMs: number
  getScene(): ChronoScene; dispatch(command: EditorCommand): void; disabled: boolean
}) {
  const [draft, setDraft] = useState(value)
  const [error, setError] = useState('')
  useEffect(() => { setDraft(value); setError('') }, [value, layerId])
  const invalid = draft < range.min || draft > range.max
  const commit = (key: boolean) => {
    if (disabled || invalid || key && !timelineId) return
    try {
      dispatch(makeConfigureDepth25DCmd(getScene(), { layerId, z: draft, ...(key ? { timelineId, timeMs } : {}) }))
      setError('')
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)) }
  }
  return <div className="space-y-1">
    <div className="text-xs text-slate-300">Depth (Z · px)</div>
    <div className="flex flex-wrap items-start gap-1">
      <div className="min-w-28 flex-1">
        <ScrubInput fieldLabel="Depth (Z)" value={draft} min={range.min} max={range.max} resetValue={0}
          disabled={disabled} onChange={setDraft} />
      </div>
      <button type="button" className={action} disabled={disabled || invalid || draft === value} onClick={() => commit(false)}>Apply Z</button>
      <button type="button" className={action} disabled={disabled || invalid || !timelineId} onClick={() => commit(true)}>Key Z</button>
    </div>
    {(error || invalid) && <p role="status" className="text-xs text-amber-200">{error || `Enter a depth between ${range.min} and ${range.max} px.`}</p>}
  </div>
}
