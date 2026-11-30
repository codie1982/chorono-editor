import { Euler, MathUtils, Quaternion, Vector3 } from 'three'
import type { ModelVector } from '../../content/types'
import type { ClosedEdgeLoop } from '../poly/closedEdgeLoops'
import type { MeshSnapshot } from '../poly/meshSnapshot'
import { captureNativeBind } from './nativeSkinBinding'
import { type NativeBone, type NativeSkinSource, zeroBoneTransform } from './nativeSkinSource'

export const NATIVE_LOOP_JOINTS = ['Shoulder', 'Elbow', 'Wrist'] as const
export type NativeLoopJoint = (typeof NATIVE_LOOP_JOINTS)[number]
export type NativeChainLoops = Partial<Record<NativeLoopJoint, ClosedEdgeLoop>>
export type NativeChainIds = readonly [string, string]

/** Build two native bones with +Y aligned along consecutive mesh-local loop
 * centers. The wrist is the forearm tail. Existing rigs keep pose, weights,
 * helper bindings and corrective targets. New skins start without weights.
 * This pure operation owns no scene or Undo state and is shared by preview
 * and commit. IDs are reserved by the caller for the lifetime of its draft. */
export function nativeLoopChain(mesh: MeshSnapshot, loops: NativeChainLoops, ids: NativeChainIds, existing?: NativeSkinSource): NativeSkinSource {
  const { Shoulder, Elbow, Wrist } = loops
  if (!Shoulder || !Elbow || !Wrist) throw new Error('Choose the shoulder, elbow and wrist loops.')
  const vertices = [...Shoulder.vertexIds, ...Elbow.vertexIds, ...Wrist.vertexIds]
  if (new Set(vertices).size !== vertices.length) throw new Error('Choose three loops that do not share vertices.')
  const point = ({ x, y, z }: ModelVector) => new Vector3(x, y, z)
  const upper = point(Elbow.center).sub(point(Shoulder.center)), lower = point(Wrist.center).sub(point(Elbow.center))
  const upperLength = upper.length(), lowerLength = lower.length()
  if (Math.min(upperLength, lowerLength) < 1e-6) throw new Error('Adjacent loop centers must be at least one micrometre apart.')
  const y = new Vector3(0, 1, 0), rootRotation = new Quaternion().setFromUnitVectors(y, upper.normalize())
  const localLower = lower.normalize().applyQuaternion(rootRotation.clone().invert())
  const elbowRotation = new Quaternion().setFromUnitVectors(y, localLower)
  const degrees = (q: Quaternion) => {
    const { x, y, z } = new Euler().setFromQuaternion(q, 'XYZ')
    const clean = (r: number) => r === 0 ? 0 : MathUtils.radToDeg(r)
    return { x: clean(x), y: clean(y), z: clean(z) }
  }
  const bone = (id: string, name: string, parentId: string | null, position: ModelVector, q: Quaternion, displayLength: number): NativeBone =>
    ({ id, name, parentId, restLocal: { position, rotation: degrees(q) }, poseDelta: zeroBoneTransform(), displayLength, deform: true })
  const bones = [
    ...(existing?.bones ?? []),
    bone(ids[0], 'Upper Arm', null, Shoulder.center, rootRotation, upperLength),
    bone(ids[1], 'Forearm', ids[0], { x: 0, y: upperLength, z: 0 }, elbowRotation, lowerLength),
  ]
  const source: NativeSkinSource = existing ?? { version: 1, bones: [], bind: { inputFingerprint: '', restFingerprint: '', inverseBind: {} }, weights: {}, morphs: [] }
  return captureNativeBind(mesh, { ...source, bones })
}
