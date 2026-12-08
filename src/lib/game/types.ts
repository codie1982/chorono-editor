import type { GameBehaviorBinding, GameBehaviorGraph } from './behavior/types'
import type { GameSceneModule, GameVariant } from './presentation/types'
import type { GameEntryFlowV1 } from './setup/gameEntryFlow'
import type { GameSettings } from './setup/gameSettings'
import type { GameUiScreenV1 } from './ui-screen/types'
import type { GameIKBindings } from './ik/types'
import type { GameParameterInput, GameParameterSchema } from './parameters/types'
import type { GameSetupFlow, GameSetupFlowLink } from './parameters/setupFlow'
import type { GamePrefab, GamePrefabMemberLink } from './prefab/types'
import type { GameTileAtlasV1, GameTileMapV1 } from './tilemap/types'

/** Authored 2D pose in parent-local design units. Rotation is clockwise in degrees. */
export interface GameTransform2D {
  x: number
  y: number
  rotation: number
  scaleX: number
  scaleY: number
}

/** An Actor-local manipulation point in unscaled design units. */
export interface GameManipulationPivot2D {
  readonly x: number
  readonly y: number
}

/** Game-owned planar primitives. The renderer centers them at the Actor origin. */
export type GameShape2DKind = 'rectangle' | 'ellipse' | 'polygon' | 'line'

/** Visual bounds in local design units. A Line uses height as stroke thickness. */
export interface GameShape2D {
  readonly kind: GameShape2DKind
  readonly width: number
  readonly height: number
  readonly color: string
}

/** Unshadowed radial point light centered at the Actor's world position.
 * Radius is in Level design units. Its circular footprint is independent of
 * Actor rotation and scale. Intensity is normalized from zero to one. */
export interface GameLight2D {
  readonly radius: number
  readonly intensity: number
  readonly color: string
}

/** Bind post-physics movement inputs to a machine in the Actor's effective
 * Visual2D composition. Empty IDs are editable drafts. */
export interface GameAnimationBinding {
  readonly stateMachineId: string
  readonly speedParameterId: string
  readonly groundedParameterId?: string
}

/** A linked 2D visual. An explicit emitter layer remains scoped to its existing
 * composition and allows an Editor guide and a dedicated capability check. */
export interface GameVisual2D {
  type: 'visual2d'
  compositionId: string
  /** Optional layer or group to draw in isolation within this composition. */
  readonly sourceLayerId?: string
  readonly emitterLayerId?: string
  /** Project image identity and placement size in Game design units. The
   * composition ID resolves to a derived drawing source for this binding. */
  readonly sprite?: GameSpriteSource
  /** A model rendered into the planar Game profile and placed in the spatial Scene view. */
  readonly model?: GameModelLink
}

/** Stable source key in the project 3D Modeling collection. An omitted part links the scene. */
export interface GameModelLink {
  readonly sceneId: string
  readonly part?: { readonly kind: 'primitive' | 'shape' | 'instance'; readonly id: string }
}

export interface GameSpriteSource {
  readonly assetId: string
  readonly width: number
  readonly height: number
}

/** The first Game profile supports one component per role. Extension payloads
 * remain source data even when the corresponding implementation is unavailable. */
export type GameComponent = { id: string } & (
  | GameVisual2D
  | ({ type: 'animationController2d' } & GameAnimationBinding)
  | ({ type: 'ikController2d' } & GameIKBindings)
  | ({ type: 'shape2d' } & GameShape2D)
  | ({ type: 'light2d' } & GameLight2D)
  | { type: 'boxCollider2d'; width: number; height: number }
  | { type: 'trigger2d'; width: number; height: number; priority: number }
  | { type: 'player2d'; speed: number; jumpSpeed?: number; coyoteTicks?: number; jumpBufferTicks?: number }
  | { type: 'unknown'; typeId: string; payload: unknown }
)

/** Stable writable component fields within the first planar profile. */
export type GameComponentNumericField = 'shape2d.width' | 'shape2d.height' | 'boxCollider2d.width' | 'boxCollider2d.height'
  | 'trigger2d.width' | 'trigger2d.height' | 'trigger2d.priority' | 'player2d.speed'
  | 'player2d.jumpSpeed' | 'player2d.coyoteTicks' | 'player2d.jumpBufferTicks' | 'light2d.radius' | 'light2d.intensity'

export type GameAnimationBindingField = 'animationController2d.stateMachineId' | 'animationController2d.speedParameterId'
  | 'animationController2d.groundedParameterId'

export type GameComponentField = GameComponentNumericField | GameAnimationBindingField | 'visual2d.compositionId' | 'shape2d.kind'
  | 'shape2d.color' | 'light2d.color'

/** One instance field value keyed by its role and property, independent of its display label. */
export type GameComponentFieldOverride =
  | { field: GameComponentNumericField; value: number }
  | { field: GameAnimationBindingField; value: string }
  | { field: 'visual2d.compositionId'; value: string }
  | { field: 'shape2d.kind'; value: GameShape2DKind }
  | { field: 'shape2d.color' | 'light2d.color'; value: string }

/** One authored part of an assembly. A missing parent places it below the root. */
export interface GameAssemblyMember {
  readonly id: string
  readonly name: string
  readonly parentId?: string
  readonly transform: GameTransform2D
  readonly components: readonly GameComponent[]
}

/** Bind a planar initial pose to a stable member and a member-local hinge point. */
export interface GameAssemblyHinge {
  readonly memberId: string
  readonly pivot: GameManipulationPivot2D
  readonly angleDegrees: number
  readonly initialPose: 'closed' | 'ajar'
}

/** Versioned Object Definition source for a freely authored first-level assembly. */
export interface GameAssemblyV1 {
  readonly version: 1
  readonly members: readonly GameAssemblyMember[]
  readonly hinge?: GameAssemblyHinge
}

/** A saved scene instance. Full local components take precedence over sparse
 * field differences and shared defaults of the same role. */
export interface SceneEntity {
  id: string
  name: string
  definitionId?: string
  parentId?: string
  transform: GameTransform2D
  /** Authoring anchor for spatial tools. Missing means the Actor's origin. */
  manipulationPivot2d?: GameManipulationPivot2D
  /** Stable source link on a materialized part. Its root owns the definition link. */
  assemblyMember?: { readonly rootId: string; readonly memberId: string }
  /** Definition identity and placement-local correspondence for an authored Prefab. */
  prefabMember?: GamePrefabMemberLink
  components: readonly GameComponent[]
  componentFieldOverrides?: readonly GameComponentFieldOverride[]
  parameterInputs?: readonly GameParameterInput[]
}

/** Shared, versioned defaults that can be referenced by multiple scene instances. */
export interface EntityDefinition {
  id: string
  name: string
  revision: number
  components: readonly GameComponent[]
  assembly?: GameAssemblyV1
  parameters?: GameParameterSchema
  setupFlow?: GameSetupFlowLink
}

/** Camera bounds are level space, with a custom zone defined by its minimum
 * world X/Y and positive world-unit width and height. */
export type GameCamera2DBounds = { readonly kind: 'level' | 'unbounded' }
  | { readonly kind: 'custom'; readonly x: number; readonly y: number; readonly width: number; readonly height: number }

/** Follow settings owned by one Level's camera. The target ID resolves within
 * that Level. Dead-zone axes are half-extents in projected world units. Damping
 * uses a time constant in seconds, with zero selecting immediate movement. */
export interface GameCamera2DFollow {
  readonly targetId: string
  readonly deadZone: { readonly x: number; readonly y: number }
  readonly smoothingSeconds: number
  readonly bounds: GameCamera2DBounds
}

/** Level-owned orthographic camera with a world-space center and vertical span
 * in projected units. The design aspect determines horizontal span. Cameras
 * with no follow block retain their original authored center during Play. */
export interface GameCamera2D {
  readonly id: string
  readonly name: string
  readonly x: number
  readonly y: number
  readonly viewHeight: number
  readonly follow?: GameCamera2DFollow
}

/** Playable level projections over the common XY gameplay floor. */
export type GameLevelProfile = '2d' | '2.5d'

/** Side Scroller simulation uses the level's Y-down design units. Gravity is
 * in design units per second squared and maximum fall speed is per second. */
export interface GameSideScrollerPhysics2D {
  readonly kind: 'side-scroller'
  readonly gravityY: number
  readonly maxFallSpeed: number
}

/** Editable level source in XY design units, separate from its Play session. */
export interface Level {
  id: string
  name: string
  width: number
  height: number
  /** Older sources omit this field and render in 2D. */
  profile?: GameLevelProfile
  /** Omission uses the four-direction Top Down simulation. */
  physics2d?: GameSideScrollerPhysics2D
  camera2d?: GameCamera2D
  /** Optional HUD-role document. Omission inherits the Game's HUD. */
  hudScreenId?: string
  initialHealth?: number
  entities: readonly SceneEntity[]
  spawns: readonly { id: string; name: string; x: number; y: number }[]
  exits: readonly { id: string; entityId: string; levelId: string; spawnId: string }[]
  behaviors?: readonly GameBehaviorBinding[]
  /** Saved, editor-applied sets of local component field values. */
  variants?: readonly GameVariant[]
  /** Level-local orthogonal visual grids and their solid collision masks. */
  tileMaps?: readonly GameTileMapV1[]
}

/** Ordered set of levels and the entry point for one game in the shared project. */
export interface GameDefinition {
  id: string
  name: string
  levelIds: readonly string[]
  /** Level-only entry for legacy v1 readers. Authoring keeps it current with EntryFlow. */
  entryLevelId: string
  entryFlow?: GameEntryFlowV1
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
  setupFlows?: readonly GameSetupFlow[]
  /** Repeatable 2D visual hierarchies referencing the existing object definitions. */
  sceneModules?: readonly GameSceneModule[]
  /** Reusable Actor hierarchies, including gameplay components and bindings. */
  prefabs?: readonly GamePrefab[]
  /** Reusable Game Sprite Sheet and Tileset sources. */
  tileAtlases?: readonly GameTileAtlasV1[]
  /** Reusable, author-owned screen-space interface documents. */
  uiScreens?: readonly GameUiScreenV1[]
  /** Optional Content Library locations keyed by stable asset kind and ID. */
  libraryFolders?: Readonly<Record<string, string>>
}
