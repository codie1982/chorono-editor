/** Stable gameplay actions shared by Game Settings and the player. */
export const GAME_INPUT_ACTIONS = ['move-left', 'move-right', 'move-up', 'move-down', 'jump', 'interact', 'pause'] as const
export type GameInputAction = typeof GAME_INPUT_ACTIONS[number]

/** Button names in W3C standard gamepad index order. */
export const GAMEPAD_STANDARD_BUTTONS = [
  'Button South', 'Button East', 'Button West', 'Button North', 'Left Bumper', 'Right Bumper',
  'Left Trigger', 'Right Trigger', 'Select', 'Start', 'Left Stick Press', 'Right Stick Press',
  'D-pad Up', 'D-pad Down', 'D-pad Left', 'D-pad Right', 'Home',
] as const

export const GAMEPAD_STICK_DEAD_ZONE_MAX = 0.9
export const GAMEPAD_SENSITIVITY_MIN = 0.1
export const GAMEPAD_SENSITIVITY_MAX = 4
export const GAME_KEY_BINDINGS_MAX = 4

/** Versioned per-Game input sources. Missing bindings are unassigned. The
 * logical touch stick and buttons are presented only when individually enabled.
 * Gamepad buttons use indices from the browser standard mapping. Dead zone is
 * normalized from zero to one and sensitivity is a dimensionless multiplier. */
export interface GameInputMap {
  readonly version: 1
  readonly devices: { readonly keyboard: boolean; readonly gamepad: boolean; readonly touch: boolean }
  readonly keyboard: Readonly<Partial<Record<GameInputAction, readonly string[]>>>
  readonly gamepad: {
    readonly stick: 'left' | 'right' | 'none'
    readonly buttons: Readonly<Partial<Record<GameInputAction, number>>>
    readonly deadZone: number
    readonly sensitivity: number
    readonly invertY: boolean
  }
  readonly touch: { readonly stick: boolean; readonly jump: boolean; readonly interact: boolean; readonly pause: boolean }
}

/** Default for a newly authored map. Projects with no map retain the legacy
 * profile, including their previous Escape transport and gamepad behavior. */
export const DEFAULT_GAME_INPUT_MAP: GameInputMap = Object.freeze({
  version: 1,
  devices: Object.freeze({ keyboard: true, gamepad: true, touch: true }),
  keyboard: Object.freeze({
    'move-left': Object.freeze(['KeyA', 'ArrowLeft']), 'move-right': Object.freeze(['KeyD', 'ArrowRight']),
    'move-up': Object.freeze(['KeyW', 'ArrowUp']), 'move-down': Object.freeze(['KeyS', 'ArrowDown']),
    jump: Object.freeze(['Space']), interact: Object.freeze(['KeyE']), pause: Object.freeze(['Escape']),
  }),
  gamepad: Object.freeze({
    stick: 'left', deadZone: 0.15, sensitivity: 1, invertY: false,
    buttons: Object.freeze({ 'move-left': 14, 'move-right': 15, 'move-up': 12, 'move-down': 13, jump: 0, interact: 2, pause: 9 }),
  }),
  touch: Object.freeze({ stick: true, jump: true, interact: true, pause: true }),
})

const namedKeys = new Set([
  'Space', 'Escape', 'Enter', 'Backspace', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown',
  'Insert', 'Delete', 'Home', 'End', 'PageUp', 'PageDown', 'Backquote', 'Backslash', 'BracketLeft',
  'BracketRight', 'Comma', 'Equal', 'Minus', 'Period', 'Quote', 'Semicolon', 'Slash', 'IntlBackslash',
  'IntlRo', 'IntlYen', 'ShiftLeft', 'ShiftRight', 'NumpadAdd', 'NumpadDecimal', 'NumpadDivide',
  'NumpadEnter', 'NumpadEqual', 'NumpadMultiply', 'NumpadSubtract',
])

/** Whether the portable keyboard authoring and replay format can store a
 * KeyboardEvent.code. Keep focus movement, system modifiers and media buttons outside
 * the gameplay map so they remain available to the host. */
export function isBindableGameInputCode(code: string): boolean {
  return namedKeys.has(code) || (code === code.trim() && /^(?:Key[A-Z]|Digit[0-9]|F(?:[1-9]|1[0-9]|2[0-4])|Numpad[0-9])$/.test(code))
}

/** Test a JSON object boundary before inspecting fields. */
function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

/** Check all required device flags. Extra metadata remains in source. */
function booleanFields(value: unknown, fields: readonly string[]): boolean {
  return record(value) && fields.every(field => typeof value[field] === 'boolean')
}

/** Validate ordered keyboard alternatives or one standard gamepad button per
 * action. A physical control can only belong to one action in Gameplay. */
function assertBindings(value: unknown, device: 'keyboard' | 'gamepad'): void {
  if (!record(value)) throw new Error(`Invalid Game ${device} bindings.`)
  const seen = new Set<string | number>()
  for (const [action, binding] of Object.entries(value)) {
    if (!GAME_INPUT_ACTIONS.some(item => item === action)) throw new Error(`Unknown Game input action: ${action}.`)
    if (device === 'keyboard') {
      if (!Array.isArray(binding) || binding.length > GAME_KEY_BINDINGS_MAX
        || !binding.every(code => typeof code === 'string' && isBindableGameInputCode(code))) {
        throw new Error(`Invalid Game keyboard binding for ${action}.`)
      }
      for (const code of binding) {
        if (seen.has(code)) throw new Error(`Game keyboard binding ${code} is already assigned.`)
        seen.add(code)
      }
    } else {
      if (typeof binding !== 'number' || !Number.isInteger(binding) || binding < 0 || binding >= GAMEPAD_STANDARD_BUTTONS.length) {
        throw new Error(`Invalid Game gamepad binding for ${action}.`)
      }
      if (seen.has(binding)) throw new Error(`Gamepad button ${GAMEPAD_STANDARD_BUTTONS[binding]} is already assigned.`)
      seen.add(binding)
    }
  }
}

/** Check the schema at project and package input boundaries without mutating
 * the document. Throws with a device or setting location on invalid values. */
export function assertGameInputMap(value: unknown): asserts value is GameInputMap {
  if (!record(value) || value.version !== 1) throw new Error('Unsupported Game Input Map version.')
  if (!booleanFields(value.devices, ['keyboard', 'gamepad', 'touch'])) throw new Error('Invalid enabled Game input devices.')
  if (!booleanFields(value.touch, ['stick', 'jump', 'interact', 'pause'])) throw new Error('Invalid Game touch controls.')
  const { gamepad } = value
  if (!record(gamepad) || (gamepad.stick !== 'left' && gamepad.stick !== 'right' && gamepad.stick !== 'none')
    || typeof gamepad.invertY !== 'boolean') throw new Error('Invalid Game gamepad stick settings.')
  const { deadZone, sensitivity } = gamepad
  if (typeof deadZone !== 'number' || !Number.isFinite(deadZone) || deadZone < 0 || deadZone > GAMEPAD_STICK_DEAD_ZONE_MAX) {
    throw new Error(`Gamepad Dead Zone must be between 0 and ${GAMEPAD_STICK_DEAD_ZONE_MAX}.`)
  }
  if (typeof sensitivity !== 'number' || !Number.isFinite(sensitivity)
    || sensitivity < GAMEPAD_SENSITIVITY_MIN || sensitivity > GAMEPAD_SENSITIVITY_MAX) {
    throw new Error(`Gamepad Sensitivity must be between ${GAMEPAD_SENSITIVITY_MIN} and ${GAMEPAD_SENSITIVITY_MAX}.`)
  }
  assertBindings(value.keyboard, 'keyboard')
  assertBindings(gamepad.buttons, 'gamepad')
}

/** Compare authored controls by meaning. Binding object property order and an
 * empty keyboard slot do not constitute a Game edit. Alternative order is kept
 * because the first control is shown in player hints. */
export function sameGameInputMap(a?: GameInputMap, b?: GameInputMap): boolean {
  if (a === b) return true
  if (!a || !b) return false
  return a.devices.keyboard === b.devices.keyboard && a.devices.gamepad === b.devices.gamepad && a.devices.touch === b.devices.touch
    && a.touch.stick === b.touch.stick && a.touch.jump === b.touch.jump && a.touch.interact === b.touch.interact && a.touch.pause === b.touch.pause
    && a.gamepad.stick === b.gamepad.stick && a.gamepad.deadZone === b.gamepad.deadZone
    && a.gamepad.sensitivity === b.gamepad.sensitivity && a.gamepad.invertY === b.gamepad.invertY
    && GAME_INPUT_ACTIONS.every(action => {
      const prior = a.keyboard[action] ?? []
      const current = b.keyboard[action] ?? []
      return a.gamepad.buttons[action] === b.gamepad.buttons[action] && prior.length === current.length
        && prior.every((code, index) => code === current[index])
    })
}
