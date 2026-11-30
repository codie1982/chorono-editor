/** Serializable 2D affine matrix in Canvas order [a,b,c,d,e,f]. */
export type SkinAffine2D = readonly [number, number, number, number, number, number]

/** One ordinary sibling rig layer, with the mesh-to-bone transform captured at
 * bind time. tip is bone-local pixels; it affects auto weights, not IK length. */
export interface MeshSkinBone2D {
  readonly layerId: string
  readonly inverseBind: SkinAffine2D
  readonly origin: { readonly x: number; readonly y: number }
  readonly tip: { readonly x: number; readonly y: number }
}

/** Relative nonnegative influences; a bound vertex totals one (tolerance 1e-6).
 * An empty list explicitly leaves that vertex unbound. envelope independently
 * blends rest and skinned positions and must be in [0,1]. */
export interface MeshSkinVertex2D {
  readonly vertexId: string
  readonly influences: readonly { readonly boneId: string; readonly weight: number }[]
  readonly envelope: number
}

/** Fixed-topology linear skin binding. All bones and mesh are siblings, matching
 * Link & IK's plane contract. Rest geometry and UV stay in Mesh2D; no evaluated
 * positions, renderer objects or per-frame buffers are persisted here. */
export interface MeshSkin2D {
  readonly schemaVersion: 1
  readonly topologyHash: string
  readonly restIdentity: string
  readonly bones: readonly MeshSkinBone2D[]
  readonly vertices: readonly MeshSkinVertex2D[]
  readonly lockedBoneIds: readonly string[]
  readonly envelope: number
}
