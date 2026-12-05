import { SelectControl } from '@/components/inputs/NativeFieldControls'
import ScrubInput from '@/components/inputs/ScrubInput'
import { FRACTURE_MAX_GUIDE_FALLOFF, FRACTURE_MAX_GUIDE_RADIUS_PX,
  FRACTURE_MIN_GUIDE_FALLOFF, FRACTURE_MIN_GUIDE_RADIUS_PX } from '@/lib/fracture/FractureVariableDistribution'
import type { DestructionPreviewController } from './useDestructionPreview'

type GuideControls = Pick<DestructionPreviewController,
  'canAddGuide' | 'canEdit' | 'points' | 'guideRows' | 'selectedGuideId' | 'selectGuide'
  | 'addGuide' | 'updateGuide' | 'removeGuide' | 'moveGuideCenter'>

/** Show bound and unbound Point helpers using their scene ids. A missing Point
 * stays visible as a stale binding until its helper is restored or unbound.
 * Only center edits publish an editor command. Influence edits change the draft. */
export function DestructionPointGuides({ controller, onPlace }: {
  controller: GuideControls
  onPlace(ownerWindow: Window | null): void
}) {
  const { canAddGuide, canEdit, points, guideRows, selectedGuideId, selectGuide, addGuide, updateGuide, removeGuide, moveGuideCenter } = controller
  const bound = new Set(guideRows.map(guide => guide.helperId))
  const candidates = points.filter(point => !bound.has(point.id))
  const selected = guideRows.find(guide => guide.helperId === selectedGuideId)
  const point = selected?.point
  return <fieldset className="min-w-0 space-y-2 rounded border border-gray-700 p-2">
    <legend className="px-1 font-medium">Point guides</legend>
    <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-2">
      <button type="button" onClick={event => onPlace(event.currentTarget.ownerDocument.defaultView)}
        disabled={!canAddGuide} className="min-h-9 rounded border border-gray-600 px-2 hover:bg-gray-800 focus-visible:outline-blue-400 disabled:opacity-45">
        Add Point
      </button>
      <SelectControl aria-label="Bind existing Point" className="min-h-9 w-full" value=""
        disabled={!canAddGuide || !candidates.length} onChange={event => addGuide(event.target.value)}>
        <option value="">Bind existing Point…</option>
        {candidates.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
      </SelectControl>
    </div>
    {!!guideRows.length && <div className="max-h-36 space-y-1 overflow-y-auto">
      {guideRows.map(guide => <div key={guide.helperId} data-fracture-guide={guide.helperId}
        className="flex items-center rounded border border-gray-700">
        <button type="button" aria-pressed={selectedGuideId === guide.helperId}
          className="min-h-8 flex-1 rounded px-2 text-left aria-pressed:bg-blue-900/70 focus-visible:outline-blue-400"
          onClick={() => selectGuide(guide.helperId)} disabled={!canEdit}>
          {guide.point?.label ?? 'Missing Point'}{guide.point?.hidden && ' · hidden'}
        </button>
        <button type="button" title="Unbind this Point from the fracture"
          aria-label={`Unbind ${guide.point?.label ?? 'missing Point'}`}
          className="min-h-8 px-2 text-gray-300 focus-visible:outline-blue-400 disabled:opacity-45"
          disabled={!canEdit} onClick={() => removeGuide(guide.helperId)}>Unbind</button>
      </div>)}
    </div>}
    {selected && <div className="grid grid-cols-2 gap-2">
      {point && <><label className="min-w-0 space-y-1">Center X (px)
        <ScrubInput fieldLabel="Guide X" value={point.center.x} disableScrub disabled={!canEdit || point.locked}
          onChange={x => moveGuideCenter(selected.helperId, { ...point.center, x })} />
      </label><label className="min-w-0 space-y-1">Center Y (px)
        <ScrubInput fieldLabel="Guide Y" value={point.center.y} disableScrub disabled={!canEdit || point.locked}
          onChange={y => moveGuideCenter(selected.helperId, { ...point.center, y })} />
      </label></>}
      <label className="min-w-0 space-y-1">Radius (px)
        <ScrubInput fieldLabel="Guide radius" value={selected.radiusPx} resetValue={120}
          min={FRACTURE_MIN_GUIDE_RADIUS_PX} max={FRACTURE_MAX_GUIDE_RADIUS_PX} disabled={!canEdit}
          onChange={radiusPx => updateGuide(selected.helperId, { radiusPx })} />
      </label>
      <label className="min-w-0 space-y-1">Density (0–1)
        <ScrubInput fieldLabel="Guide density" value={selected.strength} resetValue={1}
          min={0} max={1} step={0.05} disabled={!canEdit}
          onChange={strength => updateGuide(selected.helperId, { strength })} />
      </label>
      <label className="min-w-0 space-y-1">Falloff
        <ScrubInput fieldLabel="Guide falloff" value={selected.falloff ?? 2} resetValue={2}
          min={FRACTURE_MIN_GUIDE_FALLOFF} max={FRACTURE_MAX_GUIDE_FALLOFF} step={0.25} disabled={!canEdit}
          onChange={falloff => updateGuide(selected.helperId, { falloff })} />
      </label>
    </div>}
  </fieldset>
}
