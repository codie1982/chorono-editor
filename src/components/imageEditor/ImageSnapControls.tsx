import { useEffect, useRef, useState } from 'react'
import type { SnapSettingsHook } from '@/app/hooks/useSnapSettings'
import { ViewportGridSettings } from '../canvas/controls/ViewportGridSettings'
import styles from './imageEditor.module.css'

/** Expose the shared viewport grid settings and the three texture snap
 * targets. The popover owns focus only; preferences never enter image history. */
export function ImageSnapControls({ snap, disabled }: { snap: SnapSettingsHook; disabled: boolean }) {
  const [open, setOpen] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const popover = useRef<HTMLDivElement>(null)
  const { targets, grid } = snap.settings
  useEffect(() => {
    if (!open) return
    const outside = (event: MouseEvent) => {
      if (!(event.target instanceof Element) || event.target.closest('dialog[open]')) return
      if (!popover.current?.contains(event.target)) setOpen(false)
    }
    document.addEventListener('mousedown', outside)
    return () => document.removeEventListener('mousedown', outside)
  }, [open])
  const close = () => {
    setOpen(false)
    trigger.current?.focus()
  }
  return <>
    <label><input type="checkbox" checked={grid.visible} disabled={disabled}
      onChange={event => snap.setGridVisible(event.target.checked)} />Izgara</label>
    <label><input type="checkbox" checked={targets.pixel} disabled={disabled}
      onChange={event => snap.setTarget('pixel', event.target.checked)} />Piksele yapış</label>
    <div ref={popover} className={styles.gridMenu} onKeyDown={event => {
      if (!open || event.key !== 'Escape' || event.defaultPrevented) return
      event.preventDefault(); event.stopPropagation(); close()
    }}>
      <button ref={trigger} type="button" aria-label="Izgara ayarları" title="Izgara ayarları"
        aria-expanded={open && !disabled} disabled={disabled} onClick={() => setOpen(value => !value)}>⚙</button>
      {open && !disabled && <div className="absolute left-0 bottom-full z-50 mb-1 rounded border border-gray-700 bg-gray-900 shadow-xl">
        <ViewportGridSettings showGrid={grid.visible} onToggleGrid={() => snap.setGridVisible(!grid.visible)}
          gridInFront={grid.inFront} onToggleGridFront={() => snap.setGridInFront(!grid.inFront)}
          gridSize={Math.round(grid.sizePx)} onGridSizeChange={snap.setGridSize} wholePixels onClose={close} />
      </div>}
    </div>
  </>
}
