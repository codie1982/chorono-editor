'use client'
import type { SplineBandController } from './useSplineBand'
import { bandSettingsFields } from '@/lib/spline/band/settingsFields'
import { ModifierSettingsForm } from '@/components/editorGeometry/ModifierSettingsForm'
import { SplinePreviewForm } from '../tools/SplinePreviewForm'
/** Geometry-only native Outline form over the shared class/field schema. Paint
 * is independently editable in Properties after Apply; no scene writes here. */
export function SplineBandControls({ controller: c }: { controller: SplineBandController }) {
  return <SplinePreviewForm title="Outline · Live" actionName="Outline" canApply={c.canApply} onApply={c.apply} onCancel={c.close} error={c.error}
    note="Source points remain editable and the band follows their changes. All source Objects share these settings."
    status={c.pending ? 'Calculating Outline…' : c.result ? `${c.result.outputVertices} vertices` : ''}>
    <ModifierSettingsForm descriptor={{ type: 'outlineBand', label: 'Outline', category: 'spline', addable: false, fields: bandSettingsFields }} assets={[]}
      settings={c.settings} onChange={patch => c.setSettings(previous => ({ ...previous, ...patch }))} />
    {!!c.result?.bevelFallbacks && <p className="text-amber-200">{c.result.bevelFallbacks} miter join(s) fall back to bevel.</p>}
  </SplinePreviewForm>
}
