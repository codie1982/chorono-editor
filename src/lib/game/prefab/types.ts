import type { GameBehaviorBinding, GameBehaviorGraph } from '../behavior/types'
import type { Level, SceneEntity } from '../types'

export const GAME_PREFAB_MEMBER_LIMIT = 128

/** Track the scene identity allocated for a Prefab-owned route or graph. */
export interface GamePrefabOwnedId {
  readonly templateId: string
  readonly id: string
}

/** Member and root IDs identify one materialized placement. Only the root
 * owns the correspondence for generated behaviors and exits. */
export interface GamePrefabMemberLink {
  readonly prefabId: string
  readonly rootId: string
  readonly memberId: string
  readonly graphIds?: readonly GamePrefabOwnedId[]
  readonly exitIds?: readonly GamePrefabOwnedId[]
}

/** Authoring-only template with stable member identities. Actor references
 * inside the tree use member IDs. Global sources and external Actor IDs keep
 * their existing identity; the baker only consumes materialized Level records. */
export interface GamePrefab {
  readonly version: 1
  readonly id: string
  readonly name: string
  readonly revision: number
  readonly rootId: string
  readonly sourceLevelId: string
  readonly sourceRootId: string
  readonly members: readonly SceneEntity[]
  readonly behaviors: readonly GameBehaviorBinding[]
  readonly exits: Level['exits']
  readonly graphs: readonly GameBehaviorGraph[]
}
