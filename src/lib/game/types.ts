import type { GameBehaviorBinding, GameBehaviorGraph } from './behavior/types'
import type { GameSceneModule, GameVariant } from './presentation/types'
import type { GameSettings } from './setup/gameSettings'

/** Authored 2D pose in parent-local design units. Rotation is clockwise in degrees. */
export interface GameTransform2D {
  x: number
  y: number
  rotation: number
  scaleX: number
  scaleY: number
}

/** The first Game profile supports one component per role. Extension payloads
 * remain source data even when the corresponding implementation is unavailable. */
export type GameComponent = { id: string } & (
  | { type: 'visual2d'; compositionId: string }
  | { type: 'boxCollider2d'; width: number; height: number }
  | { type: 'trigger2d'; width: number; height: number; priority: number }
  | { type: 'player2d'; speed: number }
  | { type: 'unknown'; typeId: string; payload: unknown }
)

/** Stable writable component fields within the first planar profile. */
export type GameComponentNumericField = 'boxCollider2d.width' | 'boxCollider2d.height'
  | 'trigger2d.width' | 'trigger2d.height' | 'trigger2d.priority' | 'player2d.speed'

export type GameComponentField = GameComponentNumericField | 'visual2d.compositionId'

/** One instance field value keyed by its role and property, independent of its display label. */
export type GameComponentFieldOverride =
  | { field: GameComponentNumericField; value: number }
  | { field: 'visual2d.compositionId'; value: string }

/** A saved scene instance. Full local components take precedence over sparse
 * field differences and shared defaults of the same role. */
export interface SceneEntity {
  id: string
  name: string
  definitionId?: string
  parentId?: string
  transform: GameTransform2D
  components: readonly GameComponent[]
  componentFieldOverrides?: readonly GameComponentFieldOverride[]
}

/** Shared, versioned defaults that can be referenced by multiple scene instances. */
export interface EntityDefinition {
  id: string
  name: string
  revision: number
  components: readonly GameComponent[]
}

/** Editable level source in 2D design units, separate from its Play session. */
export interface Level {
  id: string
  name: string
  width: number
  height: number
  initialHealth?: number
  entities: readonly SceneEntity[]
  spawns: readonly { id: string; name: string; x: number; y: number }[]
  exits: readonly { id: string; entityId: string; levelId: string; spawnId: string }[]
  behaviors?: readonly GameBehaviorBinding[]
  /** Saved, editor-applied sets of local component field values. */
  variants?: readonly GameVariant[]
}

/** Ordered set of levels and the entry point for one game in the shared project. */
export interface GameDefinition {
  id: string
  name: string
  levelIds: readonly string[]
  entryLevelId: string
  inputProfile?: 'keyboard-touch'
  buildProfile?: 'web' | 'mac-arm64'
  settings?: GameSettings
}

/** Project-wide Game source. No media handles, editor selections or runtime state. */
export interface GameProjectSourceV1 {
  version: 1
  games: readonly GameDefinition[]
  levels: readonly Level[]
  definitions: readonly EntityDefinition[]
  behaviorGraphs?: readonly GameBehaviorGraph[]
  /** Repeatable 2D visual hierarchies referencing the existing object definitions. */
  sceneModules?: readonly GameSceneModule[]
  /** Optional Content Library locations keyed by stable asset kind and ID. */
  libraryFolders?: Readonly<Record<string, string>>
}
