'use client'

import type { Track } from '@/lib/types'
import type { KeyGroupScale } from './hooks/useTimelineKeyScale'
import ScaleHandlesOverlay from './ScaleHandlesOverlay'

export interface KeyRangeControls {
  gestures: KeyGroupScale
  durationMs: number
  clientXToMs(clientX: number): number
}

interface Props {
  track: Track
  label: string
  selected?: boolean
  previewMs: Readonly<Record<string, number>>
  msToX(timeMs: number): number
  width: number
  scale?: KeyRangeControls
}

/** One property’s colored timing range. Both handles anchor the opposite key,
 * and preview times stay separate from the immutable endpoints of the gesture. */
export function KeyGroupRange({ track, label, selected, previewMs, msToX, width, scale }: Props) {
  let minMs = Infinity, maxMs = -Infinity, low = Infinity, high = -Infinity
  for (const key of track.keyframes) {
    const time = previewMs[key.id] ?? key.timeMs
    minMs = Math.min(minMs, key.timeMs)
    maxMs = Math.max(maxMs, key.timeMs)
    low = Math.min(low, time)
    high = Math.max(high, time)
  }
  if (maxMs <= minMs) return null
  const left = Math.max(0, msToX(low) - 6), right = Math.min(width, msToX(high) + 6)
  if (right <= left) return null
  const hue = Array.from(track.target).reduce((result, char) => (result * 31 + char.charCodeAt(0)) % 360, 0)
  return <>
    <span data-key-range="" data-active-range={selected || undefined} aria-hidden="true" className="compact-key-range"
      style={{ left, width: right - left, background: `hsl(${hue} 66% 42% / .5)`, borderColor: `hsl(${hue} 74% 73% / .7)` }} />
    {scale && <ScaleHandlesOverlay key={track.target} group={label} groupWidth={width} minMs={minMs} maxMs={maxMs}
      durationMs={scale.durationMs} clientXToMs={scale.clientXToMs} msToScreenPx={msToX}
      onBegin={() => scale.gestures.begin(track.target)} onPreview={scale.gestures.preview}
      onApply={scale.gestures.apply} onCancel={scale.gestures.cancel} />}
  </>
}
