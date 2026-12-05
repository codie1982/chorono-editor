'use client'

import { useEffect, useState } from 'react'
import type { AnimatableValue, ChronoScene } from '@/lib/types'

interface Draft {
  scene: ChronoScene
  layerId: string
  timelineId: string
  timeMs: number
  values: ReadonlyMap<string, AnimatableValue>
}

/** Keep Manual edits for already animated fields at one committed source,
 * selection and playhead. The dock and Timeline share the held values until a
 * command publishes new history, the playhead moves, or Escape clears them. */
export function useParticleKeyDraft({ scene, layerId, timelineId, timeMs, enabled }: {
  scene: ChronoScene
  layerId?: string | null
  timelineId?: string | null
  timeMs: number
  enabled: boolean
}) {
  const [draft, setDraft] = useState<Draft>()
  const active = enabled && draft?.scene === scene && draft.layerId === layerId
    && draft.timelineId === timelineId && draft.timeMs === timeMs ? draft : undefined
  useEffect(() => { if (draft && !active) setDraft(undefined) }, [draft, active])
  useEffect(() => {
    if (!active) return
    const cancel = (event: KeyboardEvent) => { if (event.key === 'Escape') setDraft(undefined) }
    window.addEventListener('keydown', cancel, true)
    return () => window.removeEventListener('keydown', cancel, true)
  }, [active])
  const hold = (target: string, value: number) => {
    if (!enabled || !layerId || !timelineId || !target.startsWith(`layers.${layerId}.`)) return
    setDraft(current => ({
      scene, layerId, timelineId, timeMs,
      values: new Map([...(current?.scene === scene && current.layerId === layerId
        && current.timelineId === timelineId && current.timeMs === timeMs ? Array.from(current.values) : []), [target, value]]),
    }))
  }
  const keyInput = active ? { label: 'Particle parameters', values: active.values,
    paths: Array.from(active.values.keys(), target => target.slice(`layers.${active.layerId}.`.length)) } : undefined
  return { values: active?.values, hold, keyInput }
}
