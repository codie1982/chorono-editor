import { useRef, type PointerEvent } from 'react'
import type { ImageSelection } from '@/lib/asset/imageDocument'
import styles from './imageEditor.module.css'

type Axis = 'scale' | 'rotate'
const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const
const degrees = 180 / Math.PI
const scalePercent = (value: number) => Math.round(Math.max(1, Math.min(800, value)) * 10) / 10

/** The draft bounds are in document pixels. Handles measure pointer motion in
 * CSS pixels about the same center used by imagePixelTransformEdit. */
export function ImageTransformHandles({ selection, canvas, zoom, angle, xPercent, yPercent, onScale, onRotate }: {
  selection: ImageSelection
  canvas: HTMLCanvasElement
  zoom: number
  angle: number
  xPercent: number
  yPercent: number
  onScale(x: number, y: number): void
  onRotate(degrees: number): void
}) {
  const anchor = useRef<{ pointer: number; x: number; y: number; bearing: number; angle: number }>()
  const w = selection.width * zoom, h = selection.height * zoom
  const cx = (selection.x + selection.width / 2) * zoom, cy = (selection.y + selection.height / 2) * zoom
  const bind = (axis: Axis, signX = 1, signY = 1) => ({
    onPointerDown(event: PointerEvent<HTMLButtonElement>) {
      if (event.button !== 0) return
      event.preventDefault()
      const bounds = canvas.getBoundingClientRect()
      const x = bounds.left + cx, y = bounds.top + cy
      anchor.current = { pointer: event.pointerId, x, y, angle,
        bearing: Math.atan2(event.clientY - y, event.clientX - x) }
      event.currentTarget.setPointerCapture(event.pointerId)
    },
    onPointerMove(event: PointerEvent<HTMLButtonElement>) {
      const start = anchor.current
      if (!start || start.pointer !== event.pointerId) return
      const x = event.clientX - start.x, y = event.clientY - start.y
      if (axis === 'rotate') {
        const delta = (Math.atan2(y, x) - start.bearing) * degrees
        onRotate(Math.round((start.angle + delta + 540) % 360 - 180))
        return
      }
      const radians = -start.angle / degrees
      const localX = x * Math.cos(radians) - y * Math.sin(radians)
      const localY = x * Math.sin(radians) + y * Math.cos(radians)
      const sx = scalePercent(localX * signX / (w / 2) * 100)
      const sy = scalePercent(localY * signY / (h / 2) * 100)
      onScale(sx, event.shiftKey ? sx : sy)
    },
    onPointerUp(event: PointerEvent<HTMLButtonElement>) {
      if (anchor.current?.pointer === event.pointerId) anchor.current = undefined
    },
    onLostPointerCapture() { anchor.current = undefined },
  })
  const width = w * xPercent / 100, height = h * yPercent / 100
  return <div className={styles.transformBounds} aria-label="Dönüşüm çerçevesi"
    style={{ width, height, left: cx - width / 2, top: cy - height / 2, transform: `rotate(${angle}deg)` }}>
    {corners.map(([x, y], index) => <button type="button" key={index} tabIndex={-1}
      aria-label={`Ölçek tutamacı ${index + 1}`} className={styles.transformHandle}
      style={{ left: x < 0 ? 0 : '100%', top: y < 0 ? 0 : '100%', cursor: x === y ? 'nwse-resize' : 'nesw-resize' }}
      {...bind('scale', x, y)} />)}
    <button type="button" aria-label="Döndürme tutamacı" tabIndex={-1} className={styles.rotateHandle} {...bind('rotate')} />
  </div>
}
