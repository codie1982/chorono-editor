import { useId, useState } from 'react'
import { SvgPathParser } from '@/lib/svg/SvgPathParser'

const parser = new SvgPathParser()

/** Hold partial SVG in the field. Commit only a complete string on blur or
 * Ctrl/Cmd+Enter, as one action. A new external value invalidates the draft.
 * Compound paths and arcs stay verbatim even when Pen cannot edit them. */
export function CustomPathInput({ value, onChange }: { value: string; onChange(value: string): void }) {
  const [draft, setDraft] = useState<{ base: string; text: string }>()
  const id = useId()
  const text = draft?.base === value ? draft.text : value
  const valid = !text.trim() || !!parser.parseComplete(text)?.length
  const apply = () => {
    if (!valid) return
    if (text !== value) onChange(text)
    setDraft(undefined)
  }
  return <>
    <textarea aria-label="Custom SVG path" aria-invalid={!valid} aria-describedby={valid ? undefined : id}
      value={text} onChange={event => setDraft({ base: value, text: event.currentTarget.value })}
      onBlur={apply} onKeyDown={event => {
        if (event.key === 'Escape') { event.stopPropagation(); event.preventDefault(); setDraft(undefined) }
        if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) { event.preventDefault(); apply() }
      }} rows={2} placeholder="M 0 0 Q 50 -40 100 0 T 200 0"
      className="w-full rounded border border-gray-600 bg-gray-800 px-2 py-1 font-mono text-[11px] text-gray-200 focus-visible:ring-2 focus-visible:ring-sky-300" />
    {!valid && <span id={id} role="status" className="text-xs text-amber-200">
      Incomplete SVG. Finish the path or press Escape to restore the saved value.
    </span>}
  </>
}
