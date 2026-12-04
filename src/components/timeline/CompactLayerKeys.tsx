'use client'

import { useMemo } from 'react'
import type { EasingType, Track } from '@/lib/types'
import { KeyGlyphLayer } from './glyphs'
import TimelineKeyframe from './TimelineKeyframe'
import { KeyGroupRange, type KeyRangeControls } from './KeyGroupRange'
import type { DragSnapshot } from './hooks/useKeyframeDrag'

interface Props {
  name: string
  tracks: readonly Track[]
  selected: ReadonlySet<string>
  previewMs: Readonly<Record<string, number>>
  width: number
  height: number
  locked: boolean
  keyGroupScale?: KeyRangeControls
  msToX(time: number): number
  onSelect(id: string, extend: boolean): void
  onDrag(leader: DragSnapshot, lone: boolean, extend: boolean): (event: React.PointerEvent) => void
  onDelete(target: string, id: string): void
  onEasing(target: string, id: string, easing: EasingType): void
  onMenu?(target: string, id: string, event: React.MouseEvent): void
  onEdit?(target: string, id: string, event: React.MouseEvent): void
}

/** Render real keyframes in the layer lane. Each key retains its owning
 * track for edits, drag and Undo. Bands span the first to last key of each
 * property and use a stable, 50%-opaque fill without editing the scene. */
export function CompactLayerKeys(props: Props) {
  const { tracks, previewMs, msToX, width, height, selected } = props
  const keys = useMemo(() => tracks.flatMap(track => track.keyframes.map(key => ({ target: track.target, key }))), [tracks])
  const points = useMemo(() => keys.map(({ key }, sourceIndex) => ({
    id: key.id, sourceIndex, x: msToX(previewMs[key.id] ?? key.timeMs), y: height / 2,
  })), [keys, msToX, previewMs, height])
  if (!keys.length || width <= 0) return null

  /** Use the existing multi-key gesture contract from any compact lane key. */
  const begin = (index: number, event: React.PointerEvent) => {
    event.stopPropagation()
    if (props.locked) return
    const { target, key } = keys[index]
    props.onDrag({ trackTarget: target, kfId: key.id, timelineId: '', originalMs: key.timeMs },
      !selected.has(key.id) && !event.shiftKey, event.shiftKey)(event)
  }

  const scalableTracks = tracks.filter(track => track.keyframes.some(key => key.timeMs !== track.keyframes[0].timeMs))
  const activeTrack = scalableTracks.find(track => track.keyframes.some(key => selected.has(key.id))) ?? scalableTracks[0]

  return <div className="compact-layer-keys">
    <KeyGlyphLayer shape="rectangle" points={points} width={width} height={height} label={props.name} selected={selected}
      onPointerDown={(point, event) => begin(point.sourceIndex, event)}
      onSelect={(point, event) => props.onSelect(point.id, event.shiftKey)}
      onContextMenu={(point, event) => props.onMenu?.(keys[point.sourceIndex].target, point.id, event)}
      onDoubleClick={(point, event) => { if (!props.locked) props.onEdit?.(keys[point.sourceIndex].target, point.id, event) }}
      renderKey={(point, accessibility) => {
        const { target, key } = keys[point.sourceIndex]
        return <TimelineKeyframe shape="rectangle" kf={key} x={point.x} y={point.y} isSelected={selected.has(key.id)}
          isDragging={previewMs[key.id] != null} glyphAccessibility={accessibility}
          onSelect={extend => props.onSelect(key.id, extend)}
          onDelete={() => { if (!props.locked) props.onDelete(target, key.id) }}
          onSetEasing={easing => { if (!props.locked) props.onEasing(target, key.id, easing) }}
          onPointerDown={event => begin(point.sourceIndex, event)}
          onContextMenu={event => props.onMenu?.(target, key.id, event)}
          onDoubleClick={event => { if (!props.locked) props.onEdit?.(target, key.id, event) }} />
      }}>
      {tracks.map(track => <KeyGroupRange key={track.target} track={track} label={track.target.split('.').slice(2).join('.')}
        previewMs={previewMs} msToX={msToX} width={width} selected={track === activeTrack}
        scale={!props.locked && track === activeTrack ? props.keyGroupScale : undefined} />)}
    </KeyGlyphLayer>
  </div>
}
