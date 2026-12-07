import { EditIconButton } from '../../editorGeometry/EditIconButton'
import { SplineToolIcon } from './SplineToolIcon'
import type { SplineUiAction } from './splineTopologyUi'

/** Render a shared spline command with the same glyph and accessible name in
 * both the viewport Quick Tools and the Edit dock. */
export function SplineActionButton({ label, glyph, reason, active, run, hint }: SplineUiAction & { hint?: string }) {
  return <EditIconButton label={label} hint={reason ?? hint} icon={<SplineToolIcon glyph={glyph} />}
    disabled={!!reason} aria-pressed={active} onClick={run} />
}
