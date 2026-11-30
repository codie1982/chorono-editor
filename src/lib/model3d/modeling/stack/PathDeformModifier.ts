import { Vector3 } from 'three'
import { PolyModifier } from './PolyModifier'
import type { PolyStage } from './polyStackSource'
import { deformPolyStage } from '../spline/deformPolyStage'
import { Curve3DSampler } from '../spline/Curve3DSampler'
import { straightPath } from '../spline/splineGeneratorSettings'
import { assertCurve3D, type Curve3D } from '../spline/spline3dSource'
import { defaultDeformerFrame, deformerFrame, deformerFrameFields } from '../spline/deformerFrame'
export const defaultPathDeformSettings = { ...defaultDeformerFrame, path: straightPath, start: 0, end: 2, stretch: false, offset: 0, wrap: false, twist: 0, tolerance: .001, frameSteps: 64 }
/** M29 fixed-topology Z→arc mapping in the same gizmo/RMF frame as Sweep.
 * Stretch maps explicit source limits to full path; otherwise metres are kept.
 * Out-of-range open paths continue rigidly along endpoint tangent. Closed wrap
 * is explicit and requires a closed regular path and whole-turn twist. Tables
 * depend only on portable path controls/settings and are runtime job-owned. */
export class PathDeformModifier extends PolyModifier {
  readonly descriptor = { type: 'pathDeform', label: 'Path Deform', category: 'Deform', fields: [
    { key: 'start', label: 'Source start Z', kind: 'number', unit: 'm' }, { key: 'end', label: 'Source end Z', kind: 'number', unit: 'm' },
    { key: 'stretch', label: 'Stretch to fit', kind: 'boolean' }, { key: 'offset', label: 'Arc offset', kind: 'number', unit: 'm' },
    { key: 'wrap', label: 'Wrap closed path', kind: 'boolean' }, { key: 'twist', label: 'Total twist', kind: 'number', unit: 'degrees' }, ...deformerFrameFields,
  ], addable: true } as const
  validate(): void {
    const s = this.settings; deformerFrame(s); assertCurve3D(s.path)
    if (Object.keys(s).sort().join(',') !== Object.keys(defaultPathDeformSettings).sort().join(',')
      || ['start', 'end', 'offset', 'twist', 'tolerance', 'frameSteps'].some(key => typeof s[key] !== 'number' || !Number.isFinite(s[key]) || Math.abs(s[key] as number) > 1e4)
      || (s.end as number) - (s.start as number) < 1e-8 || typeof s.stretch !== 'boolean' || typeof s.wrap !== 'boolean'
      || !Number.isInteger(s.frameSteps) || (s.frameSteps as number) < 4 || (s.frameSteps as number) > 256 || (s.wrap && (!s.path.closed || Math.abs((s.twist as number) / 360 - Math.round((s.twist as number) / 360)) > 1e-8))) throw new Error('Invalid Path Deform limits, wrap, twist or frame budget.')
  }
  protected evaluate(input: PolyStage): PolyStage {
    const s = this.settings, sampler = new Curve3DSampler(s.path as Curve3D, s.tolerance as number), frames = sampler.frames(s.frameSteps as number, undefined, s.twist as number), { frame, inverse } = deformerFrame(s)
    return deformPolyStage(input, p => {
      const q = new Vector3(p.x, p.y, p.z).applyMatrix4(inverse)
      let distance = (s.offset as number) + (q.z - (s.start as number)) * (s.stretch ? sampler.length / ((s.end as number) - (s.start as number)) : 1)
      if (s.wrap) distance = ((distance % sampler.length) + sampler.length) % sampler.length
      const d = Math.max(0, Math.min(sampler.length, distance)), sample = sampler.sample(d)
      const index = Math.min(frames.length - 2, Math.floor(d / sampler.length * (frames.length - 1))), a = frames[index], b = frames[index + 1], t = (d - a.distance) / (b.distance - a.distance)
      const normal = a.normal.clone().lerp(b.normal, t).addScaledVector(sample.tangent, -a.normal.clone().lerp(b.normal, t).dot(sample.tangent)).normalize()
      if (normal.lengthSq() < .5) throw new Error('Path Deform frame sampling is too coarse; increase frame segments.')
      const binormal = sample.tangent.clone().cross(normal).normalize(), result = sample.point.clone().addScaledVector(normal, q.x).addScaledVector(binormal, q.y).addScaledVector(sample.tangent, distance - d).applyMatrix4(frame)
      return { x: result.x, y: result.y, z: result.z }
    }, 'Path Deform')
  }
}
