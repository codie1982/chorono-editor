import { useRef, useState, type DragEvent } from 'react'
import { renderClipLength, resizeRenderStill, type RenderComposition, type RenderCompositionLayer } from '@/lib/model3d/render/renderComposition'
import type { DesktopRenderJob } from '@/components/desktop/desktopRender'
import styles from './ModelExportComposition.module.css'
import render from './ModelRenderWorkspace.module.css'

export const outputDragType = 'application/x-chorono-output'
const clipDragType = 'application/x-chorono-output-clip'

interface TimelineProps {
  composition: RenderComposition
  sources: ReadonlyMap<string, DesktopRenderJob>
  duration: number
  frame: number
  selectedLayer?: string
  selectedClip?: string
  label(job: DesktopRenderJob): string
  onSeek(frame: number): void
  onSelectLayer(layer: string): void
  onSelectClip(layer: string, clip: string): void
  onLayer(): void
  onToggle(layer: string): void
  onMoveLayer(layer: string, direction: number): void
  onDropOutput(job: string, layer: string, start: number): void
  onMoveClip(clip: string, layer: string, start: number): void
  onResizeStill(clip: string, layer: string, start: number, hold: number): void
  disabled: boolean
}

/** Display one shared ruler with independent layers and an accessible
 * selection path for users who place or reposition clips without dragging. */
export function ModelCompositionTimeline(props: TimelineProps) {
  const { composition, sources, duration, frame, disabled } = props
  const [resize, setResize] = useState<{ id: string; start: number; hold: number }>()
  const drag = useRef<{ pointer: number; x: number; framesPerPixel: number }>()
  const span = Math.max(composition.fps * 5, Math.ceil(duration * 1.12), duration + composition.fps)
  const percent = (i: number) => `${i / span * 100}%`
  const trackFrame = (clientX: number, element: HTMLElement) => {
    const bounds = element.getBoundingClientRect()
    return Math.max(0, Math.min(span - 1, Math.round((clientX - bounds.left) * span / Math.max(1, bounds.width))))
  }
  const drop = (event: DragEvent<HTMLDivElement>, layer: RenderCompositionLayer) => {
    event.preventDefault()
    if (disabled) return
    const start = trackFrame(event.clientX, event.currentTarget)
    const clip = event.dataTransfer.getData(clipDragType)
    const job = event.dataTransfer.getData(outputDragType)
    if (clip) props.onMoveClip(clip, layer.id, start)
    else if (job) props.onDropOutput(job, layer.id, start)
  }
  return <section className={styles.timeline} aria-label="Composition timeline">
    <div className={styles.timelineHeader}>
      <button type="button" className={render.button} disabled={disabled || composition.layers.length >= 16} onClick={props.onLayer}>+ Layer</button>
      <div className={styles.ruler} aria-hidden="true">
        {Array.from({ length: 6 }, (_, i) => <span key={i}>{(span / composition.fps * i / 5).toLocaleString(undefined, { maximumFractionDigits: 2 })}s</span>)}
      </div>
    </div>
    {composition.layers.map((layer, i) => <div className={styles.track} key={layer.id}>
      <div className={styles.trackControls} data-selected={props.selectedLayer === layer.id}>
        <button type="button" onClick={() => props.onSelectLayer(layer.id)} aria-pressed={props.selectedLayer === layer.id} title={layer.name}>{layer.name}</button>
        <button type="button" aria-label={`Show ${layer.name}`} aria-pressed={layer.visible} disabled={disabled}
          onClick={() => props.onToggle(layer.id)}>{layer.visible ? 'On' : 'Off'}</button>
        <button type="button" aria-label={`Move ${layer.name} up`} disabled={disabled || i === 0} onClick={() => props.onMoveLayer(layer.id, -1)}>↑</button>
        <button type="button" aria-label={`Move ${layer.name} down`} disabled={disabled || i === composition.layers.length - 1} onClick={() => props.onMoveLayer(layer.id, 1)}>↓</button>
      </div>
      <div className={styles.trackLane} aria-label={`${layer.name} clips`} onClick={event => {
        if (event.target === event.currentTarget) { props.onSelectLayer(layer.id); props.onSeek(trackFrame(event.clientX, event.currentTarget)) }
      }} onDragOver={event => {
        if (!disabled && (event.dataTransfer.types.includes(outputDragType) || event.dataTransfer.types.includes(clipDragType))) event.preventDefault()
      }} onDrop={event => drop(event, layer)}>
        {layer.clips.map(clip => {
          const source = sources.get(clip.jobId)
          const item = resize?.id === clip.id ? { ...clip, ...resize } : clip
          const label = source ? props.label(source) : 'Missing render'
          const update = (edge: 'start' | 'end', delta: number, commit: boolean) => {
            const next = resizeRenderStill(clip, layer, sources, composition.fps, edge, delta)
            if (!commit) setResize({ id: clip.id, ...next })
            else if (clip.start !== next.start || clip.hold !== next.hold) props.onResizeStill(clip.id, layer.id, next.start, next.hold)
          }
          return <div key={clip.id} className={styles.clipBox}
            style={{ left: percent(item.start), width: percent(renderClipLength(item, source, composition.fps)) }}>
            <button type="button" draggable={!disabled} aria-pressed={props.selectedClip === clip.id}
              title={label} className={styles.clip} data-overlay={source?.target?.mode === 'only'}
              onClick={() => props.onSelectClip(layer.id, clip.id)}
              onDragStart={event => event.dataTransfer.setData(clipDragType, clip.id)}>{label}</button>
            {source?.frameCount === 1 && (['start', 'end'] as const).map(edge =>
              <button key={edge} type="button" className={styles.resizeStill} data-edge={edge} disabled={disabled}
                aria-label={`Resize ${label} ${edge}`} title={`Resize still ${edge} · ${item.hold} frames`}
                onPointerDown={event => {
                  if (event.button !== 0 || drag.current) return
                  const lane = event.currentTarget.closest<HTMLElement>(`.${styles.trackLane}`)
                  if (!lane) return
                  event.preventDefault()
                  drag.current = { pointer: event.pointerId, x: event.clientX, framesPerPixel: span / Math.max(1, lane.clientWidth) }
                  event.currentTarget.focus({ preventScroll: true })
                  event.currentTarget.setPointerCapture(event.pointerId)
                  props.onSelectClip(layer.id, clip.id)
                }}
                onPointerMove={event => {
                  const pointer = drag.current
                  if (pointer?.pointer === event.pointerId) update(edge, Math.round((event.clientX - pointer.x) * pointer.framesPerPixel), false)
                }}
                onPointerUp={event => {
                  const pointer = drag.current
                  if (pointer?.pointer !== event.pointerId) return
                  drag.current = undefined
                  setResize(undefined)
                  update(edge, Math.round((event.clientX - pointer.x) * pointer.framesPerPixel), true)
                }}
                onLostPointerCapture={() => { drag.current = undefined; setResize(undefined) }}
                onKeyDown={event => {
                  if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
                  event.preventDefault(); event.stopPropagation()
                  update(edge, event.key === 'ArrowLeft' ? -1 : 1, true)
                }} />)}
          </div>
        })}
        <span className={styles.playhead} style={{ left: percent(frame) }} aria-hidden="true" />
      </div>
    </div>)}
  </section>
}
