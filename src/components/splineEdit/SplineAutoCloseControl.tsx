'use client'
import { CheckboxControl } from '@/components/inputs/NativeFieldControls'

import { WelcomeIcon } from '@/components/welcome/WelcomeIcon'

/** Shared line-drawing preference control. The owner keeps its browser-local
 * value outside source/history; changing it never commits or restarts a draft.
 * The same control is used before drawing and in the active drawing section. */
export function SplineAutoCloseControl({ checked, onChange }: { checked: boolean; onChange(value: boolean): void }) {
  return <label className="flex min-h-8 items-center gap-2 text-xs" title="Esc automatically closes a new line with at least four distinct points."><CheckboxControl aria-label="Spline Auto Close" checked={checked}
    onChange={event => onChange(event.target.checked)} className="accent-blue-500" />Auto Close</label>
}

/** Active Line tool options, including new layers with no source selection.
 * Kept in the existing edit dock, never in Properties or over the artwork. */
export function SplineLineDrawingControls({ autoClose, onAutoClose, onCancel }: {
  autoClose: boolean; onAutoClose(value: boolean): void; onCancel(): void
}) {
  return <section aria-label="Line drawing options" className="space-y-2 border-b border-gray-700 p-3 text-xs text-gray-300">
    <div className="flex flex-wrap items-center gap-2">
      <h3 className="font-semibold">Draw Line</h3>
      <SplineAutoCloseControl checked={autoClose} onChange={onAutoClose} />
      <button type="button" aria-label="Cancel Drawing" title="Cancel Drawing" onClick={onCancel}
        className="ml-auto inline-flex min-h-8 min-w-8 items-center justify-center rounded border border-gray-600 focus-visible:outline-2 focus-visible:outline-blue-300">
        <WelcomeIcon name="stop" size={16} />
      </button>
    </div>
    <p className="text-gray-400">Click to add points. Esc finishes the line{autoClose ? ' and closes it with four or more distinct points' : ' open'}. Enter finishes open.</p>
  </section>
}
