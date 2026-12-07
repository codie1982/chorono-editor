'use client'

import type { ModelClipEditor } from '../ModelContentTimeline'
import { detailButton } from '../DetailWorkspaceShell'
import type { Timeline } from '@/lib/types'
import styles from './ModelTaskWorkspace.module.css'

/** Keep a compact viewport transport bound to the existing private playhead. */
export function ModelAnimationTransport({ model, paths, ghost, onPaths, onGhost }: {
  model: ModelClipEditor; paths: boolean; ghost: boolean; onPaths(): void; onGhost(): void
}) {
  const { timeline, playback, durationMs } = model
  const name = timeline ? (timeline as Timeline & { name?: string }).name ?? 'Content clip' : 'Static base'
  return <div role="group" aria-label="Viewport timeline" className={styles.transport}>
    <button type="button" className={`${detailButton} !px-2 !py-0`} disabled={!timeline}
      onClick={playback.handlePlayToggle}>{playback.isPlaying ? 'Pause viewport' : 'Play viewport'}</button>
    <span title={name}>{name}</span>
    <input type="range" min={0} max={durationMs} step={1} value={playback.currentTimeMs}
      disabled={!timeline} aria-label="Viewport playhead" aria-valuetext={`${Math.round(playback.currentTimeMs)} milliseconds`}
      onChange={event => { playback.handlePause(); playback.handleSeek(event.target.valueAsNumber) }} />
    <output>{Math.round(playback.currentTimeMs)} / {durationMs} ms</output>
    <button type="button" className={`${detailButton} !px-2 !py-0`} aria-pressed={paths} disabled={!timeline} onClick={onPaths}>Motion Paths</button>
    <button type="button" className={`${detailButton} !px-2 !py-0`} aria-pressed={ghost} disabled={!timeline} onClick={onGhost}>Ghost</button>
  </div>
}
