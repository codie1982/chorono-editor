import { useEffect, useRef } from 'react'
import type { UsePathEditReturn } from '../hooks/usePathEdit'

/** Keep point actions scoped to the canvas document. Open menus, text entry and
 * live pointer transactions own their keys until they finish or cancel. */
export function PathPointTools({ pen, finish, dragging }: {
  pen: UsePathEditReturn
  finish(cancel: boolean): void
  dragging(): boolean
}) {
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const doc = root.current?.ownerDocument
    if (!doc) return
    const key = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.metaKey || event.ctrlKey || event.altKey || dragging()) return
      if (!['Delete', 'Backspace', 'Enter', 'Escape'].includes(event.key)) return
      const target = event.target as HTMLElement | null
      if (target?.closest?.('input,textarea,select,[contenteditable="true"],[role="dialog"],[role="menu"]') ||
        (event.key === 'Enter' && target?.closest?.('button')) || doc.querySelector('[role="menu"],[aria-modal="true"]')) return
      event.preventDefault()
      event.stopImmediatePropagation()
      if (event.repeat) return
      if (event.key === 'Enter' || event.key === 'Escape') finish(event.key === 'Escape')
      else pen.changePoints('Remove')
    }
    doc.addEventListener('keydown', key, true)
    return () => doc.removeEventListener('keydown', key, true)
  }, [pen, finish, dragging])
  const style = 'rounded text-[11px] px-2 min-h-7 hover:bg-slate-700 focus-visible:ring-2 focus-visible:ring-sky-300 disabled:opacity-40'
  return <div ref={root} data-viewport-cursor-block role="group" aria-label="Path point tools"
    onPointerDown={event => event.stopPropagation()}
    className="absolute bottom-12 left-3 right-3 z-40 flex max-w-fit flex-wrap gap-1 rounded border border-slate-600 bg-slate-900 p-1 text-slate-100 shadow">
    {(['Draw', 'Edit', 'Add Point', 'Remove Point'] as const).map(mode =>
      <button key={mode} type="button" aria-pressed={pen.mode === mode} className={style + (pen.mode === mode ? ' bg-blue-700' : '')}
        onClick={() => pen.setMode(mode)}>{mode}</button>)}
    {(['Corner', 'Smooth', 'Bézier'] as const).map(type =>
      <button key={type} type="button" disabled={!pen.selected.length} className={style}
        onClick={() => pen.changePoints(type)}>{type}</button>)}
    <button type="button" className={style} onClick={() => finish(false)}>Done</button>
  </div>
}
