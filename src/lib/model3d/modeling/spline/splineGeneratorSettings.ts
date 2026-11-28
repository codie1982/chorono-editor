import { polyline3D, assertCurve3D } from './spline3dSource'
import type { ModifierField } from '../../../modifiers/types'
export const squareProfile = [polyline3D('profile', [{ x: -.5, y: -.5, z: 0 }, { x: .5, y: -.5, z: 0 }, { x: .5, y: .5, z: 0 }, { x: -.5, y: .5, z: 0 }], true)]
export const latheProfile = [polyline3D('meridian', [{ x: 0, y: 0, z: 0 }, { x: .5, y: 0, z: 0 }, { x: .5, y: 2, z: 0 }, { x: 0, y: 2, z: 0 }])]
export const straightPath = polyline3D('path', [{ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 2 }])
export const defaultSplineExtrude = { profile: squareProfile, amount: 2, steps: 1, cap: true, tolerance: .001 }
export const defaultSplineSweep = { profile: squareProfile, path: straightPath, steps: 16, cap: true, twist: 0, tolerance: .001 }
export const defaultSplineLathe = { profile: latheProfile, steps: 24, angle: 360, cap: true, tolerance: .001 }
export type SplineGeneratorKind = 'splineExtrude' | 'sweep' | 'lathe'
export const generatorDefaults = { splineExtrude: defaultSplineExtrude, sweep: defaultSplineSweep, lathe: defaultSplineLathe }
/** Strict portable generator settings; profile/path controls are actual metre
 * source snapshots, never references to mutable 2D editor objects. */
export function validateSplineGenerator(kind: SplineGeneratorKind, settings: Readonly<Record<string, unknown>>): void {
  if (Object.keys(settings).sort().join(',') !== Object.keys(generatorDefaults[kind]).sort().join(',')) throw new Error('Invalid spline generator settings.')
  if (!Array.isArray(settings.profile) || !settings.profile.length || settings.profile.length > 8) throw new Error('Spline profile needs1–8 contours.')
  settings.profile.forEach(assertCurve3D)
  const numeric = (key: string, min: number, max: number) => { const value = settings[key]; if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) throw new Error(`Invalid spline ${key}.`) }
  numeric('steps', 1, 256); numeric('tolerance', 1e-6, .1)
  if (!Number.isInteger(settings.steps) || typeof settings.cap !== 'boolean') throw new Error('Spline needs integer steps and explicit cap policy.')
  if (kind === 'splineExtrude') numeric('amount', -1000, 1000)
  if (kind === 'sweep') { assertCurve3D(settings.path); numeric('twist', -3600, 3600) }
  if (kind === 'lathe') { numeric('angle', -360, 360); if (Math.abs(settings.angle as number) < 1e-6 || (settings.steps as number) < 3) throw new Error('Lathe needs nonzero angle and at least3 steps.') }
}
export const generatorFields: Record<SplineGeneratorKind, readonly ModifierField[]> = {
  splineExtrude: [{ key: 'amount', label: 'Extrude amount', kind: 'number', unit: 'm' }, { key: 'steps', label: 'Longitudinal segments', kind: 'number', step: 1 }, { key: 'cap', label: 'Cap closed profiles', kind: 'boolean' }],
  sweep: [{ key: 'steps', label: 'Path segments', kind: 'number', step: 1 }, { key: 'twist', label: 'Total twist', kind: 'number', unit: 'degrees' }, { key: 'cap', label: 'Cap open path ends', kind: 'boolean' }],
  lathe: [{ key: 'steps', label: 'Angular segments', kind: 'number', step: 1 }, { key: 'angle', label: 'Revolution angle', kind: 'number', unit: 'degrees' }, { key: 'cap', label: 'Cap partial meridian ends', kind: 'boolean' }],
}
