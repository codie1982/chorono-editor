'use client'

import { useEffect, useRef, type RefObject } from 'react'
import type { SculptBrush } from './SculptControls'
import styles from './SculptWorkspace.module.css'

/** Own a pointer-transparent brush preview in the viewport's CSS pixels.
 * Coalesce hit tests per frame and clean up on pane/mesh changes. Moving
 * the cursor never redraws the model or creates a geometry command. */
export function SculptBrushCursor({ canvas, brush, hitsSurface }: {
  canvas: RefObject<HTMLCanvasElement>
  brush: SculptBrush
  hitsSurface(x: number, y: number): boolean
}) {
  const cursor = useRef<HTMLDivElement>(null)
  const pick = useRef(hitsSurface)
  pick.current = hitsSurface
  useEffect(() => {
    const surface = canvas.current, overlay = cursor.current, window = surface?.ownerDocument.defaultView
    if (!surface || !overlay || !window) return
    let frame: number | undefined
    let point: { x: number; y: number }
    const hide = () => {
      if (frame !== undefined) window.cancelAnimationFrame(frame)
      frame = undefined
      overlay.hidden = true
    }
    const move = (event: PointerEvent) => {
      if (event.buttons || event.pointerType === 'touch') { hide(); return }
      point = { x: event.clientX, y: event.clientY }
      if (frame !== undefined) return
      frame = window.requestAnimationFrame(() => {
        frame = undefined
        const box = surface.getBoundingClientRect()
        const x = point.x - box.left, y = point.y - box.top
        overlay.hidden = !pick.current(x, y)
        if (!overlay.hidden) { overlay.style.left = `${x}px`; overlay.style.top = `${y}px` }
      })
    }
    surface.addEventListener('pointermove', move)
    surface.addEventListener('pointerleave', hide)
    surface.addEventListener('pointerdown', hide)
    surface.addEventListener('wheel', hide)
    window.addEventListener('blur', hide)
    return () => {
      hide()
      surface.removeEventListener('pointermove', move)
      surface.removeEventListener('pointerleave', hide)
      surface.removeEventListener('pointerdown', hide)
      surface.removeEventListener('wheel', hide)
      window.removeEventListener('blur', hide)
    }
  }, [canvas])
  return <div ref={cursor} hidden aria-hidden="true" data-sculpt-footprint="" className={styles.footprint}
    style={{ width: 2 * brush.radius, height: 2 * brush.radius }}>
    <div data-falloff={brush.profile} style={{ opacity: brush.strength / 100 }} />
  </div>
}
