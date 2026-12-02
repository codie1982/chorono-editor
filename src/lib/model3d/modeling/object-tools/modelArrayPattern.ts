import { Matrix4, Vector3 } from 'three'
import { arraySpanStep } from '../../../array/ArrayDistribution'

export type ModelArrayPattern = {
  pattern: 'linear' | 'radial'; count: number; mode: 'incremental' | 'total'
  stepX: number; stepY: number; stepZ: number
  axis: 'x' | 'y' | 'z'; centerX: number; centerY: number; centerZ: number
  angle: number; closed: boolean
}
export const defaultModelArrayPattern: Readonly<ModelArrayPattern> = { pattern: 'linear', count: 3, mode: 'incremental', stepX: 2, stepY: 0, stepZ: 0,
  axis: 'y', centerX: 0, centerY: 0, centerZ: 0, angle: 360, closed: true }
export const modelArrayFields = [
  { key: 'pattern', label: 'Pattern', kind: 'select', options: [{ value: 'linear', label: 'Linear' }, { value: 'radial', label: 'Radial' }] },
  { key: 'count', label: 'Count (includes source)', kind: 'number', min: 1, max: 128, step: 1, integer: true, clampInput: true },
  { key: 'mode', label: 'Linear spacing', kind: 'select', options: [{ value: 'incremental', label: 'Per copy' }, { value: 'total', label: 'Total span' }] },
  ...(['X', 'Y', 'Z'] as const).map(axis => ({ key: `step${axis}`, label: `Step ${axis}`, kind: 'number' as const, unit: 'm', step: .1 })),
  { key: 'axis', label: 'Radial axis', kind: 'select', options: ['x', 'y', 'z'].map(value => ({ value, label: value.toUpperCase() })) },
  ...(['X', 'Y', 'Z'] as const).map(axis => ({ key: `center${axis}`, label: `Center ${axis}`, kind: 'number' as const, unit: 'm', step: .1 })),
  { key: 'angle', label: 'Arc', kind: 'number', unit: 'degrees', step: 15 },
  { key: 'closed', label: 'Closed arc (exclude repeated endpoint)', kind: 'boolean' },
] as const

/** Validate serialized M02/native-array parameters before any occurrence or
 * geometry allocation. Source is index0, total count1–128. Unknown fields,
 * nonfinite/beyond±100km coordinates and arcs beyond±360° reject. Linear mode
 * interprets XYZ as per-copy or total span; radial angle is always total arc. */
export function assertModelArrayPattern(value: Readonly<Record<string, unknown>>): asserts value is ModelArrayPattern {
  if (Object.keys(value).sort().join(',') !== Object.keys(defaultModelArrayPattern).sort().join(',')
    || !['linear', 'radial'].includes(String(value.pattern)) || !Number.isInteger(value.count) || Number(value.count) < 1 || Number(value.count) > 128
    || !['incremental', 'total'].includes(String(value.mode)) || !['x', 'y', 'z'].includes(String(value.axis)) || typeof value.closed !== 'boolean'
    || ['stepX', 'stepY', 'stepZ', 'centerX', 'centerY', 'centerZ', 'angle'].some(key => typeof value[key] !== 'number' || !Number.isFinite(value[key]) || Math.abs(Number(value[key])) > (key === 'angle' ? 360 : 1e5))) throw new Error('Array requires count 1–128, finite local-metre coordinates, arc ±360° and supported linear/radial settings.')
}

/** Shared 3D occurrence math for independent object copies and M02 mesh
 * realization. The caller supplies a working-frame→consumer-space matrix.
 * Each returned matrix is detached and index0 is exact identity. Closed arcs
 * divide by count, sharing 2D's endpoint policy without a synthetic Layer/Vec2.
 * Positive rigid rotations/translations preserve winding and uniform scale. */
export function resolveModelArrayPattern(settings: ModelArrayPattern, reference = new Matrix4()): readonly Matrix4[] {
  assertModelArrayPattern(settings)
  const inverse = reference.clone().invert(), axis = new Vector3(Number(settings.axis === 'x'), Number(settings.axis === 'y'), Number(settings.axis === 'z'))
  return Array.from({ length: settings.count }, (_, i) => {
    if (!i) return new Matrix4()
    const t = settings.mode === 'total' ? arraySpanStep(i, settings.count) : i
    const local = settings.pattern === 'linear' ? new Matrix4().makeTranslation(settings.stepX * t, settings.stepY * t, settings.stepZ * t)
      : new Matrix4().makeTranslation(settings.centerX, settings.centerY, settings.centerZ)
        .multiply(new Matrix4().makeRotationAxis(axis, arraySpanStep(settings.angle, settings.count, settings.closed) * i * Math.PI / 180))
        .multiply(new Matrix4().makeTranslation(-settings.centerX, -settings.centerY, -settings.centerZ))
    return reference.clone().multiply(local).multiply(inverse)
  })
}
