import { useEffect, useRef, useState } from 'react'
import type { SnapSettingsHook } from '@/app/hooks/useSnapSettings'
import { ViewportGridSettings } from '../canvas/controls/ViewportGridSettings'
import styles from './imageEditor.module.css'

/** Expose the shared viewport grid settings and the three texture snap
 * targets. The popover owns focus only; preferences never enter image history. */
export function ImageSnapControls({ snap, disabled, onOpenSettings }: { snap: SnapSettingsHook; disabled: boolean; onOpenSettings?(): void }) {
  const [open, setOpen] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const popover = useRef<HTMLDivElement>(null)
  const { enabled, targets, grid } = snap.settings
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
      onChange={event => snap.setGridVisible(event.target.checked)} />Grid</label>
    <label><input type="checkbox" checked={targets.pixel} disabled={disabled || !enabled}
      onChange={event => snap.setTarget('pixel', event.target.checked)} />Snap to pixels</label>
    <div ref={popover} className={styles.gridMenu} onKeyDown={event => {
      if (!open || event.key !== 'Escape' || event.defaultPrevented) return
      event.preventDefault(); event.stopPropagation(); close()
    }}>
      <button ref={trigger} type="button" aria-label="Grid settings" title="Grid settings"
        aria-expanded={onOpenSettings ? undefined : open && !disabled} aria-haspopup={onOpenSettings ? 'dialog' : undefined}
        disabled={disabled} onClick={() => { if (onOpenSettings) onOpenSettings(); else setOpen(value => !value) }}>⚙</button>
      {open && !disabled && <div className="absolute left-0 bottom-full z-50 mb-1 rounded border border-gray-700 bg-gray-900 shadow-xl">
        <label className="px-3 pt-3"><input type="checkbox" checked={enabled}
          onChange={event => snap.setEnabled(event.target.checked)} />Enable snapping</label>
        <ViewportGridSettings showGrid={grid.visible} onToggleGrid={() => snap.setGridVisible(!grid.visible)}
          gridInFront={grid.inFront} onToggleGridFront={() => snap.setGridInFront(!grid.inFront)}
          gridColor={grid.color} onGridColorChange={snap.setGridColor}
          gridSize={Math.round(grid.sizePx)} onGridSizeChange={snap.setGridSize} wholePixels onClose={close} />
      </div>}
    </div>
  </>
}
