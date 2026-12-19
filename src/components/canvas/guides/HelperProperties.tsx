'use client'
import { helperLabels, helperName } from '@/lib/geometry/guides/ViewportMeasurement'
import { AnnotationControls } from './AnnotationControls'
import type { HelperSelection } from './HelperSelection'
import { HelperCoordinates } from './HelperCoordinates'
import { HelperLinkControls } from './HelperLinkControls'
import { MeasurementControls } from './MeasurementControls'

/** Properties mirrors the active selection without inventing a renderable layer. */
export function HelperProperties({ state }: { state: HelperSelection }) {
  const { selected } = state
  if (selected.length !== 1) return <p className="p-3 text-xs">{selected.length} helpers selected</p>
  const helper = selected[0]
  return <section className="grid gap-3 overflow-auto p-3 text-xs text-slate-200" aria-label="Helper properties">
    <h3 className="break-words font-semibold">{helperName(helper, state.helpers.indexOf(helper))}</h3>
    <p>{helperLabels[helper.kind]}</p>
    <HelperCoordinates key={helper.id} state={state} helper={helper} disabled={state.disabled || !!helper.locked || !!helper.link} />
    <MeasurementControls key={'measure-'+helper.id} helper={helper} state={state} />
    <HelperLinkControls key={'link-'+helper.id} helper={helper} state={state} />
    <AnnotationControls helper={helper} disabled={state.disabled || !!helper.locked}
      onChange={value => state.update(helper.id, { circleLabels: value.circleLabels, linePurpose: value.linePurpose })} />
  </section>
}
