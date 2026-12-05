'use client'
import type { Layer } from '@/lib/types'
import ModifierStackPanel from './ModifierStackPanel'
import type { GeometryEditPanelProps } from './GeometryEditPanel'

/** Closed source/compatibility drawer. Existing source,
 * conversion and legacy modifier records keep their evaluator and editing UI.
 * The compatibility stack uses the same Collapse control and native command
 * as the main stack, including the host's optional result focus.
 * Loading/opening this drawer never changes the source/history. */
export function SplineSourceHistory(props: GeometryEditPanelProps & { layer: Layer; showStack?: boolean }) {
  const { layer } = props
  if (props.view === 'tools') return null
  return <section aria-label="Spline source and history" className="space-y-2">
    <details className="rounded border border-gray-700 p-2" aria-label="Source / History">
      <summary className="cursor-pointer font-semibold">Source / History</summary>
      <div className="pt-3">{props.showStack && (layer.modifierStack || layer.geometryConversion) ? <ModifierStackPanel {...props} />
        : layer.modifierStack || layer.geometryConversion ? <p className="text-gray-400">The modifier stack retains the original source and ordered operations. Collapse creates editable result geometry. Undo restores the stack.</p>
        : <p className="text-gray-400">Editable spline source · {Object.keys(layer.spline?.points ?? {}).length} points. Geometry tools apply directly; Undo keeps each edit.</p>}</div>
    </details>
  </section>
}
