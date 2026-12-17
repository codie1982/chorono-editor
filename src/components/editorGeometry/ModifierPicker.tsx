'use client'
import { useState } from 'react'
import { TextControl } from '@/components/inputs/NativeFieldControls'
import ContextMenu, { type MenuItem } from '@/components/ui/ContextMenu'

/** Type-filtered chooser reusing the editor's keyboard/outside-dismiss menu.
 * Selection asks the host to create a real instance. The registry owns options;
 * showHeading=false places the same accessible trigger in a stack header. */
export function ModifierPicker<T extends string>({ kind, items, selected, disabled, showHeading = true, onSelect }: {
  kind: 'Spline' | 'Mesh'; items: readonly { id: T; label: string; category?:string; disabledReason?:string }[]
  selected: T | ''; disabled?: boolean; showHeading?: boolean; onSelect(value: T | ''): void
}) {
  const [menu, setMenu] = useState<{ x: number; y: number; portalTarget?:HTMLElement } | null>(null)
  const [query,setQuery]=useState('')
  const choices:MenuItem[]=[]
  const sections = new Set(items.map(item=>item.category))
  sections.forEach(category=>{
    const matched = items.filter(item=>item.category===category && (item.label+' '+(category??'')).toLowerCase().includes(query.trim().toLowerCase()))
    if (category && matched.length) choices.push({kind:'separator',heading:category})
    for (const item of matched) choices.push({ kind:'action',label:item.label,disabled:disabled||!!item.disabledReason,
      disabledReason:item.disabledReason,onSelect:()=>{ onSelect(item.id);setQuery('') } })
  })
  const active = items.find(item => item.id === selected)
  return <div className="min-w-0 space-y-2">
    <div className="flex flex-wrap items-center justify-between gap-2">
      {showHeading && <h3 className="font-semibold">{kind} modifiers</h3>}
      {items.length > 6 && <TextControl aria-label={'Search '+kind+' modifiers'} placeholder="Search modifiers" value={query}
        className="min-h-8 w-32 max-w-full flex-1" disabled={disabled} onChange={event=>setQuery(event.target.value)}
        onKeyDown={event=>{
          if (event.key==='Escape') setQuery('')
          if (event.key==='Enter') event.currentTarget.parentElement?.querySelector('button')?.click()
        }} />}
      <button type="button" aria-label={`Add ${kind} modifiers`} aria-haspopup="menu" aria-expanded={!!menu} disabled={disabled||!choices.length}
        className="min-h-8 rounded border border-gray-600 bg-gray-800 px-2.5 py-1.5 text-xs hover:bg-gray-700 focus-visible:outline focus-visible:outline-orange-300 disabled:opacity-40"
        onClick={event => { const rect = event.currentTarget.getBoundingClientRect(); setMenu(menu ? null : { x: rect.left, y: rect.bottom + 4, portalTarget:event.currentTarget.ownerDocument?.body }) }}>+ Add modifiers</button>
    </div>
    {active && <div className="flex items-center gap-1 rounded border border-orange-400/60 bg-orange-500/10">
      <button type="button" aria-pressed="true" className="min-h-8 flex-1 px-2.5 py-1.5 text-left text-orange-100" onClick={() => onSelect(active.id)}>{active.label}</button>
      <button type="button" aria-label={`Close ${active.label} settings`} title="Close modifier settings" className="min-h-8 min-w-8 rounded text-gray-300 hover:bg-gray-700 focus-visible:outline focus-visible:outline-orange-300" onClick={() => onSelect('')}>×</button>
    </div>}
    {!choices.length && <p role="status">No matching modifiers</p>}
    {menu && <ContextMenu {...menu} autoFocus label={'Add '+kind+' modifiers'} onClose={() => setMenu(null)} items={choices} />}
  </div>
}
