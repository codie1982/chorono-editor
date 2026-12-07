'use client'
import { CheckboxControl } from '@/components/inputs/NativeFieldControls'
import type { SplineEditController } from './useSplineEditSelection'
import { DocumentationHelp } from '@/components/help/DocumentationHelp'
import type { BooleanOperationActions } from '../booleanPreview/useBooleanOperationActions'
import { EditIconButton } from '../editorGeometry/EditIconButton'
import { SplineToolIcon } from './tools/SplineToolIcon'

const operations = [
  ['union', 'Union', 'Combine selected closed areas; keep only the outer boundary and real holes.'],
  ['subtract', 'Subtract', 'Subtract the remaining selected areas from the first selected Object (A − B).'],
  ['intersect', 'Intersect', 'Keep only the area shared by the selected Objects.'],
  ['xor', 'XOR', 'Exclude overlapping areas.'],
  ['attach', 'Attach', 'Keep independent contours without solving areas; + picks an existing spline.'],
] as const

/** Existing-layer pick mode and shared Boolean actions. Owns no geometry or
 * history: all surfaces reuse the guarded Attach/Boolean native commands. */
export function SplineAttachControls({ controller, disabled, onBegin, booleanActions, onStructure }: {
  controller: SplineEditController; disabled?: boolean; onBegin?(): void; booleanActions: BooleanOperationActions; onStructure?(kind: 'compound' | 'separate'): void
}) {
  const recipe = booleanActions.owner?.booleanOperation
  const operation = recipe?.operation ?? controller.attachOperation
  return <section aria-label="Add to this Spline" className="space-y-2 rounded border border-gray-700 p-2">
    <div className="flex items-center justify-between gap-2">
      <div className="flex items-center justify-between gap-2">
        <h4 className="font-medium">Spline Boolean &amp; Paths</h4>
        <DocumentationHelp topic="editor/canvas/compound-splines#make-a-compound-path-with-a-hole" compact />
      </div>
      <EditIconButton label="Add existing splines" aria-pressed={controller.attaching}
        hint="Pick existing spline objects to attach." icon={<SplineToolIcon glyph="attach" />}
        disabled={disabled} onClick={() => { if (!controller.attaching) onBegin?.(); controller.setAttaching(!controller.attaching) }}
        />
    </div>
    <label className="flex items-center gap-2 text-gray-300">
      <CheckboxControl aria-label="Non-destructive spline Boolean" checked={!!recipe || controller.nonDestructive}
        disabled={disabled || !!recipe} onChange={event => controller.setNonDestructive(event.target.checked)} />
      Non-Destructive · keep sources
    </label>
    <div role="group" aria-label="Spline area operation" className="flex flex-wrap gap-1.5">
      {operations.map(([value, label, hint]) => <EditIconButton key={value} label={`Spline operation ${label}`}
        aria-pressed={operation === value} hint={hint} icon={<SplineToolIcon glyph={value === 'attach' ? 'boolean' : value} />}
        disabled={disabled || value === 'attach' && !!recipe}
        onClick={() => {
          if (value !== 'attach' && !booleanActions.applyObjects(value)) return
          controller.setAttachOperation(value)
          if (controller.mode !== 'object') controller.enter('object')
        }} />)}
    </div>
    <div role="group" aria-label="Spline path structure" className="flex flex-wrap gap-2">
      <EditIconButton label="Compound Path" disabled={disabled || !!recipe} icon={<SplineToolIcon glyph="compound" />} onClick={() => onStructure?.('compound')} />
      <EditIconButton label="Separate Paths" disabled={disabled || !!recipe} icon={<SplineToolIcon glyph="separate" />} onClick={() => onStructure?.('separate')} />
    </div>
    {controller.attaching && <p aria-live="polite" className="text-gray-400">Pick an Object, spline or shape. Press Esc to finish.</p>}
    {recipe && <>
      <p className="text-gray-400">A: {booleanActions.primaryName} · {recipe.inputs.length} inputs. Operation buttons recalculate all inputs.{recipe.reverse && ' Subtraction order: B − A.'}</p>
      <div className="flex flex-wrap gap-2">
        <EditIconButton label="Merge Paths" disabled={disabled || !booleanActions.canFinish} icon={<SplineToolIcon glyph="apply" />} onClick={booleanActions.merge} />
        <EditIconButton label="Separate Inputs" disabled={disabled || !booleanActions.canFinish} icon={<SplineToolIcon glyph="separate" />} onClick={booleanActions.separate} />
      </div>
      <p className="text-gray-400">Merge creates editable contours at the saved curve tolerance. Undo restores the original operation and inputs.</p>
    </>}
  </section>
}
