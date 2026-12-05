'use client'

import { useEffect, useRef, type PointerEvent, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { PointerGestureSession, type PointerGestureSample } from '@/components/canvas/interactions/PointerGestureSession'
import { usePanelOwnerDocument } from '@/components/ui/panelOwnerDocument'
import { WelcomeIcon } from '@/components/welcome/WelcomeIcon'
import { rigViewportSlots, type RigViewportSlot } from '../modelViewportPreferences'
import styles from '../ModelViewport.module.css'

/** The primary button steps through slots. A captured drag can address a
 * specific pane or its compact tab in the same document. Pointer samples
 * update only the guide so a drag does not re-render the model viewports. */
export function ModelRigViewTransfer({ layout, nextSlot, onSave }: {
  layout: RefObject<HTMLDivElement>; nextSlot: RigViewportSlot
  onSave(slot: RigViewportSlot, step: boolean): void
}) {
  const owner = usePanelOwnerDocument()
  const gesture = useRef<PointerGestureSession | null>(null)
  const guide = useRef<SVGLineElement>(null)
  useEffect(() => () => gesture.current?.cancel('lostpointercapture'), [owner])

  /** Capture one primary press. Only a click on the button or a drop onto a
   * visible slot writes a camera snapshot. Cancel and out-of-bounds drops do nothing. */
  const begin = (event: PointerEvent<HTMLButtonElement>) => {
    const viewport = owner?.defaultView
    if (!viewport || event.button !== 0 || gesture.current) return
    const button = event.currentTarget
    const start = { x: event.clientX, y: event.clientY }
    const bounds = button.getBoundingClientRect()
    const line = guide.current
    let dragging = false
    event.preventDefault()
    button.focus({ preventScroll: true })
    line?.setAttribute('x1', String(bounds.left + bounds.width / 2))
    line?.setAttribute('y1', String(bounds.top + bounds.height / 2))
    const update = (pointer: PointerGestureSample) => {
      if (!dragging && Math.hypot(pointer.clientX - start.x, pointer.clientY - start.y) < 5) return
      dragging = true
      line?.setAttribute('x2', String(pointer.clientX))
      line?.setAttribute('y2', String(pointer.clientY))
      line?.setAttribute('visibility', 'visible')
    }
    const end = () => { guide.current?.setAttribute('visibility', 'hidden'); gesture.current = null }
    gesture.current = new PointerGestureSession({
      eventTarget: viewport,
      move: update,
      up: pointer => {
        update(pointer)
        end()
        const target = button.ownerDocument.elementFromPoint(pointer.clientX, pointer.clientY)
        if (!dragging) {
          if (target && button.contains(target)) onSave(nextSlot, true)
          return
        }
        const destination = target?.closest<HTMLElement>('[data-rig-view-slot]')
        if (!destination || !layout.current?.contains(destination)) return
        const slot = rigViewportSlots.find(index => String(index) === destination.dataset.rigViewSlot)
        if (slot) onSave(slot, false)
      },
      cancel: end,
      diagnostics: { owner: 'model3d.rig-view-transfer' },
    }, event)
  }

  return <>
    <button type="button" className={`${styles.trigger} ${styles.saveRigView}`}
      aria-label={`Save View to Rig preview ${nextSlot}`} aria-keyshortcuts="1 2 3"
      title={`Save View to Rig preview ${nextSlot} · Drag or press 1–3 to choose a preview`}
      onPointerDown={begin} onClick={event => { if (event.detail === 0) onSave(nextSlot, true) }}
      onKeyDown={event => {
        if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return
        const slot = rigViewportSlots.find(index => String(index) === event.key)
        if (!slot) return
        event.preventDefault(); event.stopPropagation()
        if (!event.repeat) onSave(slot, false)
      }}>
      <WelcomeIcon name="save" size={15} /><span className={styles.saveRigViewLabel}>Save View</span><span aria-hidden="true">{nextSlot}</span>
    </button>
    {owner && createPortal(<svg aria-hidden="true" className="pointer-events-none fixed inset-0 z-[80] h-full w-full">
      <line ref={guide} visibility="hidden" stroke="#facc15" strokeWidth={2} strokeDasharray="6 4" />
    </svg>, owner.body)}
  </>
}
