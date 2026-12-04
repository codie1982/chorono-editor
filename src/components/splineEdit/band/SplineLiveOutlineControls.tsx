import { CheckboxControl } from '@/components/inputs/NativeFieldControls'
import { DocumentationHelp } from '@/components/help/DocumentationHelp'
import type { SplineBandController } from './useSplineBand'
import { SplineActionButton } from '../tools/SplineActionButton'

/** Source-guide visibility is an editor preference; enable and explicit Bake
 * are separately undoable source commands. Available in every Edit sub-mode. */
export function SplineLiveOutlineControls({ controller: c, disabled, showCollapse = true }: { controller: SplineBandController; disabled?: boolean; showCollapse?: boolean }) {
  if (!c.liveRecord) return null
  return <section aria-label="Live Outline controls" className="space-y-2 rounded border border-orange-400/40 p-2">
    <div className="flex items-center justify-between gap-2">
      <h4 className="font-semibold">Live Outline</h4>
      <DocumentationHelp topic="editor/canvas/spline-modeling#convert-a-stroke-to-a-path" compact />
    </div>
    <label className="flex min-h-8 items-center gap-2"><CheckboxControl aria-label="Outline enabled" disabled={disabled} checked={c.liveRecord.enabled} onChange={e => c.setEnabled(e.currentTarget.checked)} />Outline enabled</label>
    <label className="flex min-h-8 items-center gap-2"><CheckboxControl aria-label="Show source line" checked={c.sourceGuideVisible} onChange={e => c.setSourceGuideVisible(e.currentTarget.checked)} />Show source line</label>
    <p className="text-gray-400">Edit the original line; its band follows. The source guide is hidden in exports.</p>
    {showCollapse && <SplineActionButton label="Bake Outline / Stroke to Path" glyph="apply" run={c.bake}
      reason={disabled ? 'Source editing is unavailable.' : undefined} />}
    {c.error && <p role="alert" className="text-amber-300">{c.error}</p>}
  </section>
}
