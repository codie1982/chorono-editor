import type { GameComponentField, GameComponentFieldOverride, GameTransform2D } from '../types'

export type { GameComponentFieldOverride, GameComponentNumericField as GameVariantNumericField } from '../types'
export type GameVariantField = GameComponentField

/** One required component field on a stable entity ID within a level. */
export type GameVariantPatch = { entityId: string } & GameComponentFieldOverride

/** An ordered, authorable set of required property changes on one level. */
export interface GameVariant {
  id: string
  name: string
  patches: readonly GameVariantPatch[]
}

/** Reusable planar decoration. One template member becomes one ordinary
 * SceneEntity in each placement. Module templates contain source references
 * and poses, with render and media ownership remaining in their original modes. */
export interface GameSceneModule {
  id: string
  name: string
  version: 1
  members: readonly {
    id: string
    name: string
    parentId?: string
    definitionId?: string
    transform: GameTransform2D
  }[]
}
