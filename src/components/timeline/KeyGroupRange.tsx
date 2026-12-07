'use client'

import type { Track } from '@/lib/types'
import { keyedChannelPalette } from '@/lib/timeline/keyedChannelPalette'
import type { KeyGroupScale } from './hooks/useTimelineKeyScale'
import ScaleHandlesOverlay from './ScaleHandlesOverlay'

export interface KeyRangeControls {
  gestures: KeyGroupScale
  durationMs: number
  clientXToMs(clientX: number): number
  beginMove(track: Track, event: React.PointerEvent<HTMLButtonElement>): void
  select(track: Track, extend: boolean): void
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

/** One property's range. Its body moves the keys together, while either
 * endpoint handle scales about the opposite endpoint. Preview times never
 * replace the authored endpoints used to begin a gesture. */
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
  const palette = keyedChannelPalette(track.target)
  const style = { left, width: right - left, background: palette.fill, borderColor: palette.border }
  return <>
    {scale ? <button type="button" data-key-range="" data-key-range-body="" data-active-range={selected || undefined}
      aria-label={`Select all ${label} keys`} title={`Drag to move all ${label} keys`}
      className="compact-key-range pointer-events-auto cursor-ew-resize touch-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-300" style={style}
      onPointerDown={event => scale.beginMove(track, event)}
      onClick={event => { event.stopPropagation(); if (event.detail === 0) scale.select(track, event.shiftKey) }} />
      : <span data-key-range="" data-active-range={selected || undefined} aria-hidden="true" className="compact-key-range" style={style} />}
    {scale && <ScaleHandlesOverlay key={track.target} group={label} groupWidth={width} minMs={minMs} maxMs={maxMs}
      durationMs={scale.durationMs} clientXToMs={scale.clientXToMs} msToScreenPx={msToX}
      onBegin={() => scale.gestures.begin(track.target)} onPreview={scale.gestures.preview}
      onApply={scale.gestures.apply} onCancel={scale.gestures.cancel} />}
  </>
}
