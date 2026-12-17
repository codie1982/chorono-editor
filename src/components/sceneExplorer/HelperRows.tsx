'use client'
import { useEffect, useRef, useState } from 'react'
import { CheckboxControl, TextControl } from '@/components/inputs/NativeFieldControls'
import { menuCommandIcon } from '@/components/desktop/menus/DesktopMenuIcons'
import type { HelperSelection } from '@/components/canvas/guides/HelperSelection'
import { helperCategories, helperLabels, helperName } from '@/lib/geometry/guides/ViewportMeasurement'

/** Search by display label, legacy kind, named category or type:helper.
 * Never build Layer proxies or modify the Timeline when a helper is picked. */
export function HelperRows({ state, search }: { state: HelperSelection; search: string }) {
  const [edit, setEdit] = useState<string>()
  const group = useRef<HTMLDetailsElement>(null)
  const active = useRef<HTMLButtonElement>(null)
  const primary = state.selected.at(-1)?.id
  const rows = state.helpers.map((helper, i) => {
    const category = helperCategories.find(c => c.kinds.some(k => k === helper.kind))
    const label = helperName(helper, i)
    const text = ['helpers', 'type:helper', 'type:' + helper.kind, helperLabels[helper.kind], label, category?.title].join(' ').toLowerCase()
    return { helper, label, text }
  }).filter(({ text }) => search.trim().toLowerCase().split(/\s+/).every(word => text.includes(word)))
  useEffect(() => {
    if (!primary || !group.current) return
    group.current.open = true
    active.current?.scrollIntoView?.({ block: 'nearest' })
  }, [primary])
  if (!rows.length) return null
  return <details open ref={group} className="max-h-[40%] shrink-0 overflow-auto border-b border-gray-700 text-[11px]">
    <summary className="cursor-pointer px-2 py-1.5 font-semibold text-slate-200 focus-visible:outline focus-visible:outline-blue-300">Helpers ({rows.length})</summary>
    <div role="group" aria-label="Helpers">
      {rows.map(({ helper, label }) => {
        const selected = state.ids.has(helper.id)
        const rename = (value: string) => {
          setEdit(undefined)
          if (value.trim() && value.trim() !== label) state.update(helper.id, { name: value.trim() })
        }
        return <div key={helper.id} data-explorer-helper={helper.id} onContextMenu={event => state.context(helper.id, event)}
          className={'flex min-w-0 items-center gap-1 pl-3 pr-2 ' + (selected ? 'bg-blue-900 text-white' : 'hover:bg-slate-800')}>
          {edit === helper.id ? <TextControl autoFocus maxLength={128} defaultValue={label} aria-label="Rename helper" className="flex-1"
            onBlur={event => rename(event.currentTarget.value)} onKeyDown={event => {
              event.stopPropagation()
              if (event.key === 'Escape') { event.preventDefault(); setEdit(undefined) }
              if (event.key === 'Enter') { event.preventDefault(); event.currentTarget.blur() }
            }} /> :
            <button ref={helper.id === primary ? active : undefined} type="button" aria-pressed={selected}
              className="flex min-w-0 flex-1 items-center gap-2 py-1 text-left focus-visible:outline focus-visible:outline-blue-300"
              title={label + ' · Double-click or press F2 to rename'}
              onClick={event => state.select(helper.id, event.shiftKey || event.metaKey || event.ctrlKey)}
              onDoubleClick={() => !state.disabled && !helper.locked && setEdit(helper.id)}
              onKeyDown={event => { if (event.key === 'F2' && !state.disabled && !helper.locked) { event.stopPropagation(); event.preventDefault(); setEdit(helper.id) } }}>
              {menuCommandIcon('Create', 'Helpers', { id: 'helper:' + helper.kind, label: helperLabels[helper.kind] })}
              <span className="truncate">{label}</span>
            </button>}
          {(['hidden', 'locked'] as const).map(key => {
            const visible = key === 'hidden'
            const caption = (visible ? 'Visible' : 'Locked') + ' · ' + label
            return <label key={key} title={caption} className="flex min-h-6 min-w-6 items-center justify-center gap-1 text-[10px]">
              {visible ? 'V' : 'L'}<CheckboxControl aria-label={caption} checked={visible ? !helper.hidden : !!helper.locked}
                disabled={state.disabled} onChange={() => state.apply({ kind: key, value: !helper[key] },
                  selected ? state.ids : new Set([helper.id]))} />
            </label>
          })}
        </div>
      })}
    </div>
  </details>
}
