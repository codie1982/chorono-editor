import { SelectControl } from '@/components/inputs/NativeFieldControls'
import ScrubInput from '@/components/inputs/ScrubInput'
import { FRACTURE_MAX_SITE_COUNT } from '@/lib/fracture/FractureVariableDistribution'
import { defaultDestructionPatternDrafts, destructionPatternLabels, type DestructionPattern } from './destructionPatternDrafts'
import type { DestructionPreviewController } from './useDestructionPreview'

const field = 'min-w-0 space-y-1'

type PatternController = Pick<DestructionPreviewController,
  'settings' | 'patternKind' | 'selectPattern' | 'updatePattern' | 'setWoodSeed' | 'bindGlassCenter' | 'points'>

/** Present the active geometry profile and expose only the inputs it uses.
 * Point bindings use scene helper IDs; changing a profile only changes the draft. */
export function DestructionPatternControls({ controller, disabled, onAddGlassCenter }: {
  controller: PatternController
  disabled: boolean
  onAddGlassCenter(ownerWindow: Window | null): void
}) {
  const { settings, patternKind, selectPattern, updatePattern, setWoodSeed, bindGlassCenter, points } = controller
  const pattern = settings.pattern
  const centerId = pattern?.kind === 'glass' ? pattern.center?.helperId ?? '' : ''
  return <>
    <label className={field}>Pattern
      <SelectControl className="min-h-9 w-full" aria-label="Fracture pattern" value={patternKind} disabled={disabled}
        onChange={event => selectPattern(event.target.value as DestructionPattern)}>
        {Object.entries(destructionPatternLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </SelectControl>
    </label>
    {pattern && <div className="grid grid-cols-2 gap-2">
      {(pattern.kind === 'grid' || pattern.kind === 'brick') && <>
        <PatternNumber label="Columns" fieldLabel="Pattern columns" value={pattern.columns} resetValue={4}
          min={1} max={FRACTURE_MAX_SITE_COUNT} integer disabled={disabled}
          onChange={columns => updatePattern({ ...pattern, columns })} />
        <PatternNumber label="Rows" fieldLabel="Pattern rows" value={pattern.rows} resetValue={2}
          min={1} max={FRACTURE_MAX_SITE_COUNT} integer disabled={disabled}
          onChange={rows => updatePattern({ ...pattern, rows })} />
      </>}
      {pattern.kind === 'angled' && <PatternNumber label="Bands" fieldLabel="Pattern bands" value={pattern.bands}
        resetValue={6} min={2} max={FRACTURE_MAX_SITE_COUNT} integer disabled={disabled}
        onChange={bands => updatePattern({ ...pattern, bands })} />}
      {pattern.kind === 'wood' && <>
        <PatternNumber label="Cells" fieldLabel="Pattern count" value={pattern.count} resetValue={12}
          min={2} max={FRACTURE_MAX_SITE_COUNT} integer disabled={disabled}
          onChange={count => updatePattern({ ...pattern, count })} />
        <PatternNumber label="Grain stretch" fieldLabel="Pattern stretch" value={pattern.stretch} resetValue={4}
          min={1} max={16} step={0.1} disabled={disabled}
          onChange={stretch => updatePattern({ ...pattern, stretch })} />
        <PatternNumber label="Seed" fieldLabel="Seed" value={settings.seed} resetValue={1}
          min={0} max={0xffffffff} integer disabled={disabled} onChange={setWoodSeed} />
      </>}
      {pattern.kind === 'glass' && <PatternNumber label="Spokes" fieldLabel="Pattern spokes" value={pattern.spokes}
        resetValue={8} min={3} max={64} integer disabled={disabled}
        onChange={spokes => updatePattern({ ...pattern, spokes })} />}
      <PatternNumber label="Angle (°)" fieldLabel="Pattern angle" value={pattern.angleDeg}
        resetValue={defaultDestructionPatternDrafts[pattern.kind].angleDeg} min={-360} max={360} step={1}
        disabled={disabled} onChange={angleDeg => updatePattern({ ...pattern, angleDeg })} />
    </div>}
    {pattern?.kind === 'glass' && <div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-2">
      <label className={field}>Center
        <SelectControl className="min-h-9 w-full" aria-label="Glass center" value={centerId} disabled={disabled}
          onChange={event => bindGlassCenter(event.target.value)}>
          <option value="">Source center</option>
          {centerId && !points.some(point => point.id === centerId)
            && <option value={centerId}>Point unavailable</option>}
          {points.map(point => <option key={point.id} value={point.id}>{point.label}</option>)}
        </SelectControl>
      </label>
      <button type="button" disabled={disabled} onClick={event => onAddGlassCenter(event.currentTarget.ownerDocument.defaultView)}
        className="min-h-9 rounded border border-gray-600 px-2 hover:bg-gray-800 focus-visible:outline-blue-400 disabled:opacity-45">
        Add Position
      </button>
    </div>}
  </>
}

/** Keep numeric controls labeled and consistent with the editor's ScrubInput. */
function PatternNumber({ label, ...input }: {
  label: string
  fieldLabel: string
  value: number
  resetValue: number
  min: number
  max: number
  integer?: boolean
  step?: number
  disabled: boolean
  onChange(value: number): void
}) {
  return <label className={field}>{label}
    <ScrubInput step={1} {...input} />
  </label>
}
