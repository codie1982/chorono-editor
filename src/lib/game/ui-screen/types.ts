import type { GameDisplayInsets } from '../render/gameDisplayTransform'
import { GAME_FLOW_TRANSPORT_LABELS } from '../setup/gameFlowTransport'
import type { GameDisplaySettings } from '../setup/gameSettings'
import type { GameShape2DKind } from '../types'
import type { GameHudEventBinding, GameHudCommandBinding } from './motionHudBindings'

export const GAME_UI_SCREEN_ROLES = { hud: 'HUD', 'main-menu': 'Main Menu', loading: 'Loading', pause: 'Pause', result: 'Result' } as const
export type GameUiScreenRole = keyof typeof GAME_UI_SCREEN_ROLES
export const GAME_UI_SCREEN_ACTION_LABELS = {
  ...GAME_FLOW_TRANSPORT_LABELS, startGame: 'Start Game', continueGame: 'Continue',
  cancelLoad: 'Cancel loading', retryGame: 'Retry', mainMenu: 'Main Menu', hudCommand: 'Run Visual Code',
} as const
export type GameUiScreenAction = keyof typeof GAME_UI_SCREEN_ACTION_LABELS

/** Menu availability supplied by the host after checking its checkpoint and launch state. */
export interface GameUiScreenActionAvailability {
  readonly canContinue?: boolean
  readonly canCancelLoad?: boolean
  readonly busy?: boolean
}

export const GAME_UI_SCREEN_ANCHORS_X = ['left', 'center', 'right'] as const
export const GAME_UI_SCREEN_ANCHORS_Y = ['top', 'center', 'bottom'] as const

/** Layer offsets and dimensions in authored design pixels, with x right and
 * y down. Right and bottom offsets are inward. The center anchor uses a
 * signed offset from the area's center. The safe area selects the anchor
 * region and permits intentional overflow. */
interface GameUiScreenElementBase {
  readonly id: string
  readonly name: string
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
  readonly anchorX: typeof GAME_UI_SCREEN_ANCHORS_X[number]
  readonly anchorY: typeof GAME_UI_SCREEN_ANCHORS_Y[number]
  readonly safeArea: boolean
  readonly visible: boolean
  readonly color: string
}

/** A screen-space control. `color` is the background. The accessible name
 * falls back to visible text, and ties in tab order use source layer order.
 * An unset action preserves an unfinished button while authoring. */
export interface GameUiScreenButton extends GameUiScreenElementBase {
  readonly kind: 'button'
  readonly text: string
  readonly fontSize: number
  readonly textColor: string
  readonly accessibleName: string
  readonly tabOrder: number
  readonly action?: GameUiScreenAction
  /** Stable Game library definition for a linked composition or planar layer. */
  readonly visualDefinitionId?: string
  /** Runtime-only identity of a command region compiled from Motion. */
  readonly hudCommandId?: string
}

/** A normalized Health ratio published to an existing numeric 2D parameter. */
export interface GameUiScreenParameterBinding {
  readonly source: 'player.health.ratio'
  readonly parameterId: string
}

export interface GameUiScreenDataBinding {
  readonly fieldId: string
  readonly parameterId: string
  readonly publishedType?: 'number' | 'boolean' | 'string'
}

/** Stable Game Settings reference to a finished 2D composition. The 2D
 * project owns the artwork, resolution and optional parameter identity. */
export interface GameHudCompositionLink {
  readonly compositionId: string
  readonly parameterBinding?: GameUiScreenParameterBinding
  readonly dataBindings?: readonly GameUiScreenDataBinding[]
  readonly eventBindings?: readonly GameHudEventBinding[]
  readonly commandBindings?: readonly GameHudCommandBinding[]
}

/** A screen-space layer with an optional typed data binding. Text receives
 * Health points, while shape fill and 2D numeric parameters receive Health
 * ratio in the range [0, 1]. Composition and parameter IDs belong to 2D. */
export type GameUiScreenElement = GameUiScreenButton | (GameUiScreenElementBase & (
  | { readonly kind: 'text'; readonly text: string; readonly fontSize: number; readonly textBinding?: 'player.health' }
  | { readonly kind: 'shape'; readonly shape: Extract<GameShape2DKind, 'rectangle' | 'ellipse'>; readonly fillBinding?: 'player.health.ratio' }
  | ({ readonly kind: 'composition' } & GameHudCompositionLink)
))

/** Project-owned, versioned UI document. Layer identities are local to the
 * screen with paint order from back to front. Device preview and editor
 * selection are transient. A role describes the purpose of this asset. */
export interface GameUiScreenV1 {
  readonly version: 1
  readonly id: string
  readonly name: string
  readonly role: GameUiScreenRole
  readonly display: GameDisplaySettings
  readonly safeArea: GameDisplayInsets
  readonly elements: readonly GameUiScreenElement[]
}
