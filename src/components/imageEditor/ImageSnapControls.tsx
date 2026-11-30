import { useEffect, useRef, useState } from 'react'
import type { SnapSettingsHook } from '@/app/hooks/useSnapSettings'
import { ViewportGridSettings } from '../canvas/controls/ViewportGridSettings'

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
    <label><input type="checkbox" checked={targets.guides} disabled={disabled}
      onChange={event => snap.setTarget('guides', event.target.checked)} />Snap to guides</label>
    <label title={grid.visible ? undefined : 'Show the viewport grid to enable grid snapping.'}>
      <input type="checkbox" checked={targets.grid} disabled={disabled || !grid.visible}
        onChange={event => snap.setTarget('grid', event.target.checked)} />Snap to grid
    </label>
    <label><input type="checkbox" checked={targets.pixel} disabled={disabled}
      onChange={event => snap.setTarget('pixel', event.target.checked)} />Snap to pixel</label>
    <div ref={popover} className="relative" onKeyDown={event => {
      if (!open || event.key !== 'Escape' || event.defaultPrevented) return
      event.preventDefault(); event.stopPropagation(); close()
    }}>
      <button ref={trigger} type="button" aria-expanded={open && !disabled} disabled={disabled}
        onClick={() => setOpen(value => !value)}>Grid settings</button>
      {open && !disabled && <div className="absolute right-0 top-full z-50 mt-1 rounded border border-gray-700 bg-gray-900 shadow-xl">
        <ViewportGridSettings showGrid={grid.visible} onToggleGrid={() => snap.setGridVisible(!grid.visible)}
          gridInFront={grid.inFront} onToggleGridFront={() => snap.setGridInFront(!grid.inFront)}
          gridSize={Math.round(grid.sizePx)} onGridSizeChange={snap.setGridSize} wholePixels onClose={close} />
      </div>}
    </div>
  </>
}
