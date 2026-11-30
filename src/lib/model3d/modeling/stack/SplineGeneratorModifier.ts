import type { ModifierRecord } from '../../../modifiers/types'
import { PolyModifier } from './PolyModifier'
import type { PolyStage } from './polyStackSource'
import { validateSplineGenerator, generatorFields, type SplineGeneratorKind } from '../spline/splineGeneratorSettings'
import { polyline3D, type Curve3D } from '../spline/spline3dSource'
import { sweepSurface } from '../spline/sweepSurface'
import { latheSurface } from '../spline/latheSurface'
/** Native M07/M08/M09 generators share source admission, UV/material conversion
 * and existing stack/command/persistence/render adapters. Mode is fixed by the
 * registry strategy, not mutable source. A generator replaces input geometry;
 * disable passes the retained base. Zero Extrude returns input identity. */
export class SplineGeneratorModifier extends PolyModifier {
  private readonly kind: SplineGeneratorKind
  constructor(record: ModifierRecord) {
    super(record)
    if (!['splineExtrude', 'sweep', 'lathe'].includes(record.type)) throw new Error('Unsupported spline generator.')
    this.kind = record.type as SplineGeneratorKind
  }
  get descriptor() { return { type: this.kind, label: { splineExtrude: 'Spline Extrude', sweep: 'Sweep', lathe: 'Lathe' }[this.kind], category: 'Generate', fields: generatorFields[this.kind], addable: true } }
  validate(): void { validateSplineGenerator(this.kind, this.settings) }
  protected evaluate(input: PolyStage): PolyStage {
    const s = this.settings, steps = s.steps as number, tolerance = s.tolerance as number
    if (this.kind === 'lathe') return latheSurface(input, this.id, s.profile, steps, s.angle as number, s.cap as boolean, tolerance)
    if (this.kind === 'splineExtrude' && s.amount === 0) return input
    const path = this.kind === 'sweep' ? s.path as Curve3D : polyline3D('extrude', [{ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: s.amount as number }])
    const profile = this.kind === 'splineExtrude' && (s.amount as number) < 0 ? (s.profile as Curve3D[]).map(c => ({ ...c, segments: c.segments.map(segment => ({ ...segment, controls: segment.controls.map(p => ({ ...p, y: -p.y })) })) })) : s.profile
    return sweepSurface(input, this.id, profile, path, steps, s.cap as boolean, tolerance, this.kind === 'sweep' ? s.twist as number : 0)
  }
}
