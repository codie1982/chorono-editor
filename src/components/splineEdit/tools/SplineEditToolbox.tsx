import { DocumentationHelp } from '@/components/help/DocumentationHelp'
import { SplineBandControls } from '../band/SplineBandControls'
import type { SplineBandController } from '../band/useSplineBand'
import type { SplineEditMode } from '@/lib/spline/selection'
import { SplineChamferControls } from '../chamfer/SplineChamferControls'
import type { SplineChamferController } from '../chamfer/useSplineChamfer'
import { SplineFilletControls } from '../fillet/SplineFilletControls'
import type { SplineFilletController } from '../fillet/useSplineFillet'
import { SplineOutlineControls } from '../outline/SplineOutlineControls'
import type { SplineOutlineController } from '../outline/useSplineOutline'
import type { SplineToolAction } from './splineEditTools'
import { SplineActionButton } from './SplineActionButton'

const previewLabels = { chamfer: 'Preview Chamfer', fillet: 'Preview Fillet', band: 'Preview Outline', offset: 'Preview Offset' } as const

/** Mode-owned preview forms. The shared action supplies admission and opening;
 * existing controllers retain settings, cancellation, workers and Apply/Undo. */
export function SplineEditToolbox({ mode, actions, chamfer, fillet, outline, band }: {
  mode: SplineEditMode; actions: readonly SplineToolAction[]; chamfer?: SplineChamferController
  band?: SplineBandController; fillet?: SplineFilletController; outline?: SplineOutlineController
}) {
  if (!actions.length) return null
  const active = actions.find(action => action.active)?.id
  return <section aria-label={`${mode} geometry tools`} className="space-y-2">
    <div className="flex items-center justify-between gap-2">
      <h4 className="font-semibold">{mode === 'point' ? 'Point' : mode === 'edge' ? 'Edge' : 'Object'} geometry tools</h4>
      <DocumentationHelp topic="editor/canvas/spline-modeling#offset-a-path-or-round-a-corner" compact />
    </div>
    <div role="group" aria-label="Geometry previews" className="flex flex-wrap gap-1">
      {actions.map(action => <span key={action.id} data-spline-tool={action.id}>
        <SplineActionButton label={previewLabels[action.id]} glyph={action.id} reason={action.reason}
          hint={action.description} active={action.active} run={action.run} />
      </span>)}
    </div>
    {active === 'chamfer' && chamfer && <SplineChamferControls controller={chamfer} />}
    {active === 'fillet' && fillet && <SplineFilletControls controller={fillet} />}
    {active === 'band' && band && <SplineBandControls controller={band} />}
    {active === 'offset' && outline && <SplineOutlineControls controller={outline} />}
  </section>
}
