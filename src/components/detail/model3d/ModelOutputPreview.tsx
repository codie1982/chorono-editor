'use client'

import { useId, type ReactNode } from 'react'
import type { DesktopRenderJob, RenderScope } from '@/components/desktop/desktopRender'
import { modelRenderShotFrame } from '@/lib/model3d/render/modelRenderSequence'
import { useLiveRenderFrame } from './useLiveRenderFrame'
import { useRenderFrame } from './useRenderFrame'
import styles from './ModelRenderWorkspace.module.css'

/** Present one job's available frames. The one-based picker is bounded by
 * retained frames during rendering and expands as the queue progresses. */
export function ModelOutputPreview({ scope, job, frame, onFrame, onExport, children }: {
  scope: RenderScope; job?: DesktopRenderJob; frame: number
  onFrame(frame: number): void; onExport(): void; children?: ReactNode
}) {
  const available = job?.completed ?? 0
  const index = Math.min(frame, Math.max(1, available)) - 1
  const preview = useRenderFrame(scope, available ? job?.id : undefined, index)
  const partial = useLiveRenderFrame(scope, job?.state === 'rendering' ? job.id : undefined)
  const activeFrame = partial?.index === available ? partial : undefined
  const live = frame >= available ? activeFrame : undefined
  const shot = modelRenderShotFrame(job?.shots, live?.index ?? index)
  const scrubberId = useId()

  const size = job?.settings
  const aspect = size ? size.width / size.height : 1
  const message = preview?.error || (available ? 'Loading frame…' : job
    ? `Render ${job.state} · ${job.completed}/${job.frameCount} frames`
    : 'Start a render to see its frames here.')

  return <section aria-label="Render result" className={styles.preview}>
    <div className={styles.stage} aria-busy={available > 0 && !preview}>
      {live ? <div className={styles.liveFrame} style={{ width: `min(100cqw, ${100 * aspect}cqh)`, aspectRatio: aspect }}>
        <img src={live.url} alt="Frame in progress" />
        {live.regions.map(box => <span key={`${box.x}:${box.y}`} aria-hidden="true" className={styles.liveBucket}
          style={{ left: `${box.x / live.width * 100}%`, top: `${box.y / live.height * 100}%`,
            width: `${box.width / live.width * 100}%`, height: `${box.height / live.height * 100}%` }} />)}
      </div> : preview?.url && size ? <img src={preview.url} alt="Selected rendered frame" width={size.width} height={size.height}
        style={{ width: `min(100cqw, ${100 * aspect}cqh)`, height: 'auto' }} />
        : <p role="status" className={preview?.error ? styles.warning : styles.muted}>{message}</p>}
    </div>
    {job && <div className={styles.previewBar}>
      <span className={styles.muted}>{job.settings.width} × {job.settings.height}</span>
      {shot && <span>{shot.cameraName} · Source frame {shot.sourceFrame}</span>}
      {job.frameCount > 1 && <label className={styles.scrubber}>
        <span className="sr-only">Preview frame</span>
        <input type="range" id={scrubberId} min={1} max={Math.max(1, available)} value={index + 1}
          disabled={available < 2} onChange={event => onFrame(Number(event.target.value))} />
        <output htmlFor={scrubberId}>{available ? index + 1 : 0}/{job.frameCount}</output>
      </label>}
      {job.state === 'rendering' && <>
        <progress aria-label="Rendered frames" value={available + (activeFrame ? activeFrame.completedTiles / activeFrame.totalTiles : 0)} max={job.frameCount} />
        <span>{activeFrame ? `Frame ${activeFrame.index + 1} · ${activeFrame.completedTiles}/${activeFrame.totalTiles} buckets`
          : `Rendering frame ${Math.min(available + 1, job.frameCount)} of ${job.frameCount}`}</span>
      </>}
      {children}
      {job.state === 'completed' && <button type="button" className={styles.button} onClick={onExport}>Open Export</button>}
    </div>}
  </section>
}
