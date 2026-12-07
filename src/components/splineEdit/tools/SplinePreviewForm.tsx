import type { ReactNode } from 'react'
import { SplineActionButton } from './SplineActionButton'

/** Settings for an active spline preview. The owning controller supplies
 * progress, diagnostics and commands; this section has no geometry state. */
export function SplinePreviewForm({ title, actionName = title, note, status, error, canApply, onApply, onCancel, children }: {
  title: string; actionName?: string; note: string; status: string; error?: string | null; canApply: boolean
  onApply(): void; onCancel(): void; children: ReactNode
}) {
  return <section aria-label={`${title} preview settings`} className="space-y-2 rounded border border-gray-700 p-2">
    <h5 className="font-semibold">{title}</h5>
    {children}
    <p className="text-gray-400">{note}</p>
    <p role="status">{status}</p>
    {error && <p role="alert" className="text-amber-300">{error}</p>}
    <div className="flex justify-end gap-1">
      <SplineActionButton label={`Cancel ${actionName}`} glyph="cancel" run={onCancel} />
      <SplineActionButton label={`Apply ${actionName}`} glyph="apply" run={onApply}
        reason={canApply ? undefined : error ?? 'Wait for a valid preview.'} />
    </div>
  </section>
}
