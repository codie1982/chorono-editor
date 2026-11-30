import { Vector3, Quaternion } from 'three'
import { evaluateBezierControls } from '../../../geometry/bezier/controlPolygon'
import { measureBezierLength, parameterAtArcLength, type BezierLengthTable } from '../../../geometry/bezier/arcLength'
import type { ModelVector } from '../../content/types'
import { assertCurve3D, type Curve3D } from './spline3dSource'
const lerp = (a: ModelVector, b: ModelVector, t: number): ModelVector => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t })
const vector = (p: ModelVector) => new Vector3(p.x, p.y, p.z)
interface Edge { controls: readonly ModelVector[]; table: BezierLengthTable; start: number; end: number }
export interface CurveFrame { readonly distance: number; readonly point: Vector3; readonly tangent: Vector3; readonly normal: Vector3; readonly binormal: Vector3 }
/** Short-lived 3D local-metre arc sampler using the same adaptive metric and
 * inverse search as 2D. Owns detached controls/tables, no scene/cache/GPU state.
 * Cusp/zero tangent and >8192 total table samples reject. Sampling evaluates
 * original polynomials; tolerance bounds adaptive arc metric, not mesh density. */
export class Curve3DSampler {
  private readonly edges: Edge[] = []
  readonly length: number
  private readonly source: Curve3D
  constructor(source: Curve3D, tolerance = .001) {
    assertCurve3D(source)
    this.source = structuredClone(source)
    if (!Number.isFinite(tolerance) || tolerance < 1e-6 || tolerance > .1) throw new Error('Spline tolerance must be 1e-6–.1m.')
    let length = 0, samples = 0
    for (const segment of source.segments) {
      const controls = structuredClone(segment.controls), table = measureBezierLength(controls, (a, b) => Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z), lerp, tolerance / source.segments.length)
      if ((samples += table.samples.length) > 8192 || table.length < 1e-8) throw new Error('Spline has a zero-length segment or exceeds arc sampling budget.')
      this.edges.push({ controls, table, start: length, end: length + table.length }); length += table.length
    }
    this.length = length
  }
  /** Exact clamped curve point and unit derivative. Interior knots use the
   * outgoing segment. A regular source must avoid stationary endpoint handles. */
  sample(distance: number): { point: Vector3; tangent: Vector3 } {
    if (!Number.isFinite(distance)) throw new Error('Spline distance must be finite.')
    const d = Math.max(0, Math.min(this.length, distance)), edge = this.edges.find(e => d < e.end) ?? this.edges.at(-1)!
    const t = parameterAtArcLength(edge.table, d - edge.start), degree = edge.controls.length - 1
    const derivative = edge.controls.slice(1).map((p, i) => ({ x: degree * (p.x - edge.controls[i].x), y: degree * (p.y - edge.controls[i].y), z: degree * (p.z - edge.controls[i].z) }))
    const tangent = vector(evaluateBezierControls(derivative, t, lerp))
    if (tangent.length() < 1e-10) throw new Error('Spline has a zero tangent/cusp; split or repair the source.')
    return { point: vector(evaluateBezierControls(edge.controls, t, lerp)), tangent: tangent.normalize() }
  }
  /** Adaptive profile polyline retaining original segment anchors. Role keys
   * are segment ID + dyadic t, independent of coordinates; topology changes
   * require downstream rebind. Total profile output capped at256 vertices. */
  flattened() {
    const result: { id: string; point: ModelVector }[] = []
    this.edges.forEach((edge, index) => edge.table.samples.slice(0, -1).forEach(sample => result.push({ id: `${this.source.segments[index].id}_${sample.t}`, point: evaluateBezierControls(edge.controls, sample.t, lerp) })))
    if (!this.source.closed) result.push({ id: 'end', point: this.edges.at(-1)!.controls.at(-1)! })
    if (result.length > 256) throw new Error('Profile exceeds256 sampled vertices. Increase tolerance or simplify it.')
    return result
  }
  /** Minimal tangent rotation (handbook9.6, not double-reflection RMF).
   * N starts as supplied up projected off T; fallback is deterministic. Closed
   * residual roll is distributed by arc length, then user twist is added.
   * Opposite tangents reject. Returned vectors are owned by caller. */
  frames(steps: number, up: ModelVector = { x: 1, y: 0, z: 0 }, twistDegrees = 0): CurveFrame[] {
    if (!Number.isInteger(steps) || steps < 1 || steps > 256 || !Number.isFinite(twistDegrees) || Math.abs(twistDegrees) > 3600) throw new Error('Invalid frame sampling budget/twist.')
    const frames: CurveFrame[] = []
    for (let i = 0; i <= steps; i++) {
      const distance = this.length * i / steps, sample = this.sample(distance)
      let normal: Vector3
      if (!i) {
        normal = vector(up).addScaledVector(sample.tangent, -vector(up).dot(sample.tangent))
        if (normal.lengthSq() < 1e-12) { const axes = [new Vector3(1, 0, 0), new Vector3(0, 1, 0), new Vector3(0, 0, 1)].sort((a, b) => Math.abs(a.dot(sample.tangent)) - Math.abs(b.dot(sample.tangent))); normal = axes[0].addScaledVector(sample.tangent, -axes[0].dot(sample.tangent)) }
      } else {
        const previous = frames[i - 1]
        if (previous.tangent.dot(sample.tangent) < -1 + 1e-8) throw new Error('Spline has an opposite tangent/cusp.')
        normal = previous.normal.clone().applyQuaternion(new Quaternion().setFromUnitVectors(previous.tangent, sample.tangent))
      }
      normal.addScaledVector(sample.tangent, -normal.dot(sample.tangent)).normalize()
      frames.push({ distance, ...sample, normal, binormal: sample.tangent.clone().cross(normal).normalize() })
    }
    let residual = 0
    if (this.source.closed) {
      const a = frames[0], b = frames.at(-1)!
      if (a.point.distanceTo(b.point) > 1e-8 || a.tangent.dot(b.tangent) < 1 - 1e-6) throw new Error('Closed path needs continuous endpoint position/tangent.')
      residual = Math.atan2(b.normal.clone().cross(a.normal).dot(a.tangent), b.normal.dot(a.normal))
    }
    return frames.map((f, i) => {
      const normal = f.normal.clone().applyAxisAngle(f.tangent, (residual + twistDegrees * Math.PI / 180) * i / steps)
      return { ...f, normal, binormal: f.tangent.clone().cross(normal).normalize() }
    })
  }
}
