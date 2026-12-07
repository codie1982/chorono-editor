'use client'

import type { ModelRenderShot, ModelRenderShotOutput } from '@/lib/model3d/render/modelRenderSequence'
import { ModelNumber } from './ModelNumber'
import styles from './ModelRenderWorkspace.module.css'

export interface RenderCameraOption { id: string; name: string; renderable?: boolean }

/** Edit ordered camera ranges. Source frame numbers are zero based and the
 * sequence planner resolves shared endpoints before submitting any job. */
export function ModelRenderShots({ shots, cameras, lastFrame, items, frameCount, onChange }: {
  shots: readonly ModelRenderShot[]
  cameras: readonly RenderCameraOption[]
  lastFrame: number
  items: readonly (ModelRenderShotOutput & { error: string })[]
  frameCount: number
  onChange(shots: ModelRenderShot[]): void
}) {
  /** Replace a row without mutating the sequence submitted by another job. */
  const update = (index: number, patch: Partial<ModelRenderShot>) =>
    onChange(shots.map((shot, i) => i === index ? { ...shot, ...patch } : shot))
  /** Swap adjacent rows while preserving their source range. */
  const move = (index: number, offset: number) => {
    const next = [...shots], destination = index + offset
    next[index] = shots[destination]
    next[destination] = shots[index]
    onChange(next)
  }
  return <>
    <ol className={styles.renderShots}>
      {shots.map((shot, index) => <li key={index} className={styles.group}>
        <div className={styles.fields}>
          <label className={styles.field}>Camera
            <select aria-label={`Shot ${index + 1} camera`} value={shot.cameraId} onChange={event => update(index, { cameraId: event.target.value })}>
              <option value="">Choose a camera</option>
              {shot.cameraId && !cameras.some(camera => camera.id === shot.cameraId) && <option value={shot.cameraId} disabled>Missing camera</option>}
              {cameras.map(camera => <option key={camera.id} value={camera.id} disabled={camera.renderable === false}>{camera.name}</option>)}
            </select>
          </label>
          <div className={styles.pair}>
            <ModelNumber layout="column" label={`Shot ${index + 1} start frame`} value={shot.firstFrame}
              min={0} max={lastFrame} step={1} integer onChange={firstFrame => update(index, { firstFrame })} />
            <ModelNumber layout="column" label={`Shot ${index + 1} end frame`} value={shot.lastFrame}
              min={0} max={lastFrame} step={1} integer onChange={lastFrame => update(index, { lastFrame })} />
          </div>
          {items[index].error ? <p className={styles.warning}>{items[index].error}</p>
            : <p className={styles.hint}>Source frames {shot.firstFrame}–{shot.firstFrame + items[index].frameCount - 1} · {items[index].frameCount} frames</p>}
          <div className={styles.actions}>
            <button type="button" className={styles.button} disabled={!index} onClick={() => move(index, -1)} aria-label={`Move shot ${index + 1} up`}>↑</button>
            <button type="button" className={styles.button} disabled={index === shots.length - 1} onClick={() => move(index, 1)} aria-label={`Move shot ${index + 1} down`}>↓</button>
            <button type="button" className={styles.button} onClick={() => onChange(shots.filter((_, i) => i !== index))} aria-label={`Remove shot ${index + 1}`}>Remove</button>
          </div>
        </div>
      </li>)}
    </ol>
    <div className={styles.split}>
      <button type="button" className={styles.button} disabled={shots.length >= 64} onClick={() => {
        const firstFrame = Math.min(lastFrame, shots.at(-1)?.lastFrame ?? 0)
        onChange([...shots, { cameraId: cameras.find(camera => camera.renderable !== false)?.id ?? '', firstFrame, lastFrame: firstFrame }])
      }}>Add shot</button>
      <output>{frameCount} output frames</output>
    </div>
  </>
}
