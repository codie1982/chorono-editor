import { useEffect, useRef } from 'react'
import { drawViewportGrid } from '@/lib/render/drawViewportGrid'
import styles from './imageEditor.module.css'

/** Isolate the shared editor grid from painted pixels and exported frames.
 * The grid canvas and image canvas occupy the same artboard; browser zoom and
 * scroll move them together. Only document dimensions and spacing redraw it. */
export function ImageViewportGrid({ width, height, step, inFront }: {
  width: number
  height: number
  step: number
  inFront: boolean
}) {
  const surface = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const context = surface.current?.getContext('2d')
    if (!context) return
    context.clearRect(0, 0, width, height)
    drawViewportGrid(context, width, height, step)
  }, [width, height, step])
  return <canvas ref={surface} width={width} height={height} className={styles.viewportGrid}
    style={{ zIndex: inFront ? 2 : 0 }} aria-hidden="true" data-testid="texture-viewport-grid" />
}
