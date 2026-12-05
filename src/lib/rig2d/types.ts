import { pruneStrand } from './strand2d/validation'
import type { Layer } from '../types'
import type { Vec2 } from '../geometry/CoordinateSystem'
import { pruneFootContacts } from './contact2d/validation'

/** Drawn segment on an independent Group layer. The origin is the layer anchor
 * and the end lies along positive local X, measured in layer-local pixels.
 * Existing layer transform, pivotLink2d and twoBoneIK2d own motion and links. */
export interface RigBone2D {
  readonly schemaVersion: 1
  readonly length: number
}

/** Rigid link between sibling pivots. Bind coordinates are parent-local pixels
 * and degrees at the authoring frame. The layer retains its editable TRS. */
export interface PivotLink2D {
  readonly driverId: string
  readonly bindPivot: Vec2
  readonly bindRotationDeg: number
}

/** Editor guide for an ordinary animatable empty group. Segment length is
 * authored once in local pixels along +X; target controls have no segment.
 * Version-one length-only records remain segment guides through the reader;
 * new authoring writes an explicit segment kind. No source rewrite occurs. */
export type BoneGuide2D = { readonly schemaVersion: 1 } & (
  { readonly kind?: 'segment'; readonly length: number } | { readonly kind: 'target'; readonly length?: never }
)

/** Portable authoring recognition for a bone or target guide. */
export function assertBoneGuide2D(layer: Layer): void {
  const bone = layer.bone2d
  if (bone === undefined) return
  if (!bone || layer.type !== 'group' || layer.camera25d || bone.schemaVersion !== 1 ||
    bone.kind !== 'target' && (bone.kind !== undefined && bone.kind !== 'segment' || typeof bone.length !== 'number' || !Number.isFinite(bone.length) || bone.length <= 1e-8))
    throw new Error('Invalid 2D bone guide: a finite, positive v1 segment length is required for independent Group segments.')
}

/** Inclusive local geometric angles in clockwise degrees. Bounds may cross 180°
 * or span several turns. A lock retains the authored range for unlocking. */
export interface IKAngleLimit {
  readonly enabled: boolean
  readonly minDeg: number
  readonly maxDeg: number
  readonly lockedDeg?: number
}
export type IKJoint = 'shoulder' | 'elbow'

/** Constraint on the upper layer. tip is a lower-layer-local vector measured
 * from its pivot. Bend selects the side of the root-to-goal line in Y-down space. */
export interface TwoBoneIK2D {
  readonly lowerId: string
  readonly targetId: string
  readonly tip: Vec2
  /** IK influence in [0,1]. Older scenes default to full IK. */
  readonly weight?: number
  readonly bend: 1 | -1
  /** Clockwise offset from the incoming FK upper segment, in degrees. Used
   * when equal-length segments fold onto the root and any heading is valid. */
  readonly preferredShoulderOffsetDeg?: number
  readonly shoulderLimit?: IKAngleLimit
  readonly elbowLimit?: IKAngleLimit
}

/** Drop only relationships whose endpoint is being removed by subtree deletion. */
export function pruneDeletedLinks(layer: Layer, deleted: ReadonlySet<string>): Layer {
  const unlink = layer.pivotLink2d && deleted.has(layer.pivotLink2d.driverId)
  const clear = layer.twoBoneIK2d && (deleted.has(layer.twoBoneIK2d.lowerId) || deleted.has(layer.twoBoneIK2d.targetId))
  const retained=pruneStrand(pruneFootContacts(layer,deleted),deleted)
  if (!unlink && !clear) return retained
  return { ...retained, ...(unlink ? { pivotLink2d: undefined } : {}), ...(clear ? { twoBoneIK2d: undefined } : {}) }
}
