'use client'

import { useEffect, useState } from 'react'
import { modelRenderShotSample, type ModelRenderShotOutput } from '@/lib/model3d/render/modelRenderSequence'
import styles from './ModelRenderWorkspace.module.css'

export interface RenderSequenceSample { cameraId: string; timeMs: number }

/** Play ordered preview indices at output FPS, mapping each index through the
 * same camera ranges as final capture. The transient view is released on exit. */
export function ModelRenderSequencePreview({ shots, fps, count, disabled, visible, onPreview }: {
  shots: readonly ModelRenderShotOutput[]; fps: number; count: number
  disabled: boolean; visible: boolean; onPreview(sample?: RenderSequenceSample): void
}) {
  const [index, setIndex] = useState(0)
  const [active, setActive] = useState(false)
  const [playingFrom, setPlayingFrom] = useState<number>()
  const playing = playingFrom !== undefined
  const position = Math.min(index, Math.max(0, count - 1))
  const sample = modelRenderShotSample(shots, position)
  const cameraId = sample?.cameraId, sourceFrame = sample?.sourceFrame
  useEffect(() => () => onPreview(), [onPreview])
  useEffect(() => {
    if ((!visible || disabled) && active) {
      setActive(false)
      setPlayingFrom(undefined)
      onPreview()
    }
  }, [visible, disabled, active, onPreview])
  useEffect(() => {
    if (active && visible && !disabled && cameraId && sourceFrame !== undefined)
      onPreview({ cameraId, timeMs: sourceFrame * 1000 / fps })
  }, [active, visible, disabled, cameraId, sourceFrame, fps, onPreview])
  useEffect(() => {
    if (playingFrom === undefined || !visible || disabled) return
    const origin = performance.now() - playingFrom * 1000 / fps
    let request = 0
    const tick = (now: number) => {
      const next = Math.min(count - 1, Math.floor((now - origin) * fps / 1000))
      setIndex(next)
      if (next === count - 1) setPlayingFrom(undefined)
      else request = requestAnimationFrame(tick)
    }
    request = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(request)
  }, [playingFrom, visible, disabled, count, fps])

  /** Enter Scene View even when the current pane is displaying the queue. */
  function seek(next: number) {
    const frame = modelRenderShotSample(shots, next)
    if (!frame) return
    setIndex(next)
    setActive(true)
    onPreview({ cameraId: frame.cameraId, timeMs: frame.sourceFrame * 1000 / fps })
  }
  return <div className={styles.sequencePreview} role="group" aria-label="Camera sequence preview">
    <div className={styles.actions}>
      <button type="button" className={styles.button} disabled={disabled} onClick={() => {
        if (playing) setPlayingFrom(undefined)
        else {
          const start = position === count - 1 ? 0 : position
          seek(start)
          if (count > 1) setPlayingFrom(start)
        }
      }}>{playing ? 'Pause sequence' : 'Play sequence'}</button>
      {active && <button type="button" className={styles.button} onClick={() => { setPlayingFrom(undefined); setActive(false); onPreview() }}>Exit preview</button>}
    </div>
    <input type="range" aria-label="Sequence preview frame" min={0} max={Math.max(0, count - 1)} value={position}
      disabled={disabled || count < 2} onChange={event => { setPlayingFrom(undefined); seek(event.target.valueAsNumber) }} />
    <output>{sample ? `${position + 1}/${count} · ${sample.cameraName} · Source frame ${sample.sourceFrame}` : 'Add a valid shot to preview.'}</output>
  </div>
}
