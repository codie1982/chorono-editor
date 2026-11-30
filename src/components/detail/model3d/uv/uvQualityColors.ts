import type { UvQualityReport } from '@/lib/model3d/uv/quality/inspectUvQuality'

export type UvQualityLayer = 'off' | 'anisotropy' | 'area' | 'density' | 'overlap' | 'issues'
export const uvQualityLayers: Record<UvQualityLayer, string> = {
  off: 'Off', anisotropy: 'Anisotropy', area: 'Area distortion', density: 'Texel density', overlap: 'Overlap', issues: 'Face issues',
}
const neutral = '#3d86be', shortage = '#a477ed', excess = '#f6aa56', invalid = '#f05278', mirrored = '#40c1ab'

/** Presentation colors use the same thresholds as the inspector legend.
 * Missing metrics leave the atlas wireframe visible. */
export function uvQualityColors(report: UvQualityReport | undefined, layer: UvQualityLayer): ReadonlyMap<string, string> | undefined {
  if (!report || layer === 'off') return undefined
  if (layer === 'overlap') return new Map(report.overlap.faceIds.map(id => [id, invalid]))
  const colors = new Map<string, string>(), reference = report.targetDensity ?? report.totals.density
  for (const face of report.faces) {
    let color: string | undefined
    switch (layer) {
      case 'anisotropy':
        if (face.anisotropy !== undefined)
          color = face.anisotropy < 2 ? neutral : face.anisotropy < 4 ? excess : invalid
        break
      case 'area':
        if (face.areaRatio !== undefined) color = diverging(face.areaRatio, .5, 2)
        break
      case 'density':
        if (reference && face.density !== undefined) color = diverging(face.density / reference, .75, 1.25)
        break
      case 'issues': color = face.issues.length ? invalid : face.mirrored ? mirrored : undefined; break
    }
    if (color) colors.set(face.id, color)
  }
  return colors
}

/** Fixed threshold bins are comparable between analyses at the same scale. */
function diverging(ratio: number, low: number, high: number): string {
  return ratio < low ? shortage : ratio > high ? excess : neutral
}

/** Label normalized imported space separately from calibrated scene metres. */
export function qualityDensityUnit(units: UvQualityReport['units']): string {
  return units === 'metres' ? 'px/m' : units === 'normalized' ? 'px/normalized unit' : 'px/local unit'
}

/** Unit-aware text for the selected atlas overlay. */
export function uvQualityLegend(layer: UvQualityLayer, report: UvQualityReport) {
  const unit = qualityDensityUnit(report.units)
  const reference = report.targetDensity ?? report.totals.density
  switch (layer) {
    case 'off': return []
    case 'anisotropy': return [{ color: neutral, label: '1–2×' }, { color: excess, label: '2–4×' }, { color: invalid, label: '4× and above' }]
    case 'area': return [{ color: shortage, label: '<0.5×' }, { color: neutral, label: '0.5–2×' }, { color: excess, label: '>2×' }]
    case 'density': return reference ? [
      { color: shortage, label: `<${(reference * .75).toFixed(1)} ${unit}` },
      { color: neutral, label: `${(reference * .75).toFixed(1)}–${(reference * 1.25).toFixed(1)} ${unit}` },
      { color: excess, label: `>${(reference * 1.25).toFixed(1)} ${unit}` },
    ] : []
    case 'overlap': return [{ color: invalid, label: 'Overlapping interiors' }]
    case 'issues': return [{ color: invalid, label: 'Problem face' }, { color: mirrored, label: 'Intentional mirror' }]
  }
}
