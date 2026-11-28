import { Euler, Matrix4, Quaternion, Vector3 } from 'three'
import type { ModifierField } from '../../../modifiers/types'
export const defaultDeformerFrame = { centerX: 0, centerY: 0, centerZ: 0, rotateX: 0, rotateY: 0, rotateZ: 0 }
export const deformerFrameFields: readonly ModifierField[] = (['centerX', 'centerY', 'centerZ', 'rotateX', 'rotateY', 'rotateZ'] as const).map(key => ({ key, label: `Gizmo ${key.startsWith('center') ? 'center' : 'rotation'} ${key.at(-1)}`, kind: 'number', unit: key.startsWith('center') ? 'm' : 'degrees' }))
/** Rigid gizmo→mesh-local matrix, explicit metres / XYZ Euler degrees.
 * Object/world placement cancels because both mesh and gizmo are object-owned.
 * No scale is exposed, hence no singular frame or hidden scale inversion. */
export function deformerFrame(s: Readonly<Record<string, unknown>>) {
  for (const key of Object.keys(defaultDeformerFrame)) if (typeof s[key] !== 'number' || !Number.isFinite(s[key]) || Math.abs(s[key] as number) > 1e4) throw new Error('Invalid deformer gizmo frame.')
  const frame = new Matrix4().compose(new Vector3(s.centerX as number, s.centerY as number, s.centerZ as number), new Quaternion().setFromEuler(new Euler((s.rotateX as number) * Math.PI / 180, (s.rotateY as number) * Math.PI / 180, (s.rotateZ as number) * Math.PI / 180, 'XYZ')), new Vector3(1, 1, 1))
  return { frame, inverse: frame.clone().invert() }
}
