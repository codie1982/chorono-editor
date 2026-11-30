import { Vector3 } from 'three'
import { PolyModifier } from './PolyModifier'
import type { PolyStage } from './polyStackSource'
import { deformPolyStage } from '../spline/deformPolyStage'
import { defaultDeformerFrame, deformerFrame, deformerFrameFields } from '../spline/deformerFrame'
export const defaultBendSettings = { ...defaultDeformerFrame, start: -.5, end: .5, angle: 0 }
/** M20 Z-longitudinal bend in rigid gizmo space (modifier handbook profile).
 * k=angle/(end-start); x'=(R+x)cos(kq)-R, z'=start+(R+x)sin(kq).
 * Stable cosm1/sinc formulation avoids large R cancellation near zero. Outside
 * limits use endpoint rigid tangent continuation. Reject1+k*x<=1e-6 (fold).
 * This is explicitly not the main handbook's X-longitudinal sign convention. */
export class BendModifier extends PolyModifier {
  readonly descriptor = { type: 'bend', label: 'Bend', category: 'Deform', fields: [
    { key: 'angle', label: 'Bend angle', kind: 'number', unit: 'degrees' }, { key: 'start', label: 'Limit start Z', kind: 'number', unit: 'm' },
    { key: 'end', label: 'Limit end Z', kind: 'number', unit: 'm' }, ...deformerFrameFields,
  ], addable: true } as const
  validate(): void {
    const s = this.settings; deformerFrame(s)
    if (Object.keys(s).sort().join(',') !== Object.keys(defaultBendSettings).sort().join(',')
      || ['angle', 'start', 'end'].some(key => typeof s[key] !== 'number' || !Number.isFinite(s[key]) || Math.abs(s[key] as number) > 1e4)
      || (s.end as number) - (s.start as number) < 1e-8 || Math.abs(s.angle as number) > 360) throw new Error('Bend needs finite nonempty limits and angle±360 degrees.')
  }
  protected evaluate(input: PolyStage): PolyStage {
    const s = this.settings, angle = (s.angle as number) * Math.PI / 180
    if (!angle) return input
    const { frame, inverse } = deformerFrame(s), start = s.start as number, length = (s.end as number) - start, k = angle / length
    if (!k) return input
    return deformPolyStage(input, p => {
      const q = new Vector3(p.x, p.y, p.z).applyMatrix4(inverse), z = Math.max(0, Math.min(length, q.z - start)), a = k * z
      if (1 + k * q.x <= 1e-6) throw new Error('Bend folds or collapses a transverse section.')
      const sinc = Math.abs(a) < 1e-4 ? 1 - a * a / 6 + a ** 4 / 120 : Math.sin(a) / a
      const cosm1OverK = -2 * Math.sin(a / 2) ** 2 / k, outside = q.z - start - z
      const result = new Vector3(q.x * Math.cos(a) + cosm1OverK - outside * Math.sin(a), q.y, start + (z + k * z * q.x) * sinc + outside * Math.cos(a)).applyMatrix4(frame)
      return { x: result.x, y: result.y, z: result.z }
    }, 'Bend')
  }
}
