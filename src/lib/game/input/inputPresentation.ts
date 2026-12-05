import { SIDE_SCROLLER_INPUT_HELP } from './browserGamepad'
import { GAMEPAD_STANDARD_BUTTONS, type GameInputAction, type GameInputMap } from './gameInputMap'
import type { GameInputDevice } from './gameInputTrace'

/** Workspace-only device override. Auto leaves all admitted routes available. */
export const GAME_PREVIEW_INPUT_SOURCES = ['auto', 'keyboard', 'gamepad', 'touch'] as const
export type GamePreviewInputSource = typeof GAME_PREVIEW_INPUT_SOURCES[number]
export const GAME_INPUT_SOURCE_LABELS: Readonly<Record<GamePreviewInputSource, string>> = {
  auto: 'Auto', keyboard: 'Keyboard', gamepad: 'Gamepad', touch: 'Touch',
}

/** Intersect a viewport test source with the Game's support for each device.
 * Existing projects provide standard gamepad input only for Side Scroller. */
export function allowsGameInputDevice(source: GamePreviewInputSource, device: GameInputDevice,
  map: GameInputMap | undefined, supportsJump: boolean): boolean {
  if (source !== 'auto' && source !== device) return false
  return map?.devices[device] ?? (device !== 'gamepad' || supportsJump)
}

/** Resolve which on-screen controls the Game and active Level admit. Older
 * projects keep their direction pad, interaction button and optional Jump. */
export function gameTouchControls(map: GameInputMap | undefined, supportsJump: boolean) {
  const enabled = map?.devices.touch !== false
  return {
    movement: enabled && map?.touch.stick !== false,
    jump: enabled && supportsJump && map?.touch.jump !== false,
    interact: enabled && map?.touch.interact !== false,
    pause: enabled && map?.touch.pause === true,
  }
}

const horizontal: readonly GameInputAction[] = ['move-left', 'move-right']
const vertical: readonly GameInputAction[] = ['move-up', 'move-down']
const keyLabels: Readonly<Record<string, string>> = {
  ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓', Escape: 'Esc', Space: 'Space',
}

/** Keep the focus help aligned with the admitted source in both hosts. The
 * Level's locomotion profile decides which parts of the map can act. */
export function gameInputHelp(map: GameInputMap | undefined, supportsJump: boolean, source: GamePreviewInputSource = 'auto'): string {
  if (!map) {
    if (source === 'touch') return 'Touch · use the on-screen controls'
    if (source === 'gamepad') return supportsJump ? 'Gamepad · Left stick or D-pad to move · Button South to jump' : 'Gamepad is unavailable for built-in Top Down controls.'
    const keyboard = supportsJump ? 'A/D or left/right arrows to move. Space to jump. E to interact.' : 'WASD or arrow keys to move. E to interact.'
    return source === 'auto' && supportsJump ? SIDE_SCROLLER_INPUT_HELP : keyboard
  }
  const movement = supportsJump ? horizontal : [...horizontal, ...vertical]
  const actions: ReadonlyArray<readonly [string, readonly GameInputAction[]]> = [
    ['Move', movement],
    ...(supportsJump ? [['Jump', ['jump']]] as const : []),
    ['Interact', ['interact']], ['Pause / Resume', ['pause']],
  ]
  const keyboard = allowsGameInputDevice(source, 'keyboard', map, supportsJump) ? actions.flatMap(([label, bindings]) => {
    const keys = Array.from(new Set(bindings.flatMap(action => map.keyboard[action] ?? [])))
    return keys.length ? [`${label} ${keys.map(code => keyLabels[code] ?? code.replace(/^(Key|Digit)/, '')).join('/')}`] : []
  }) : []
  const gamepad = allowsGameInputDevice(source, 'gamepad', map, supportsJump) ? actions.flatMap(([label, bindings]) => {
    const buttons = bindings.flatMap<string>(action => {
      const index = map.gamepad.buttons[action]
      return index === undefined ? [] : [GAMEPAD_STANDARD_BUTTONS[index]]
    })
    if (label === 'Move' && map.gamepad.stick !== 'none') buttons.unshift(`${map.gamepad.stick === 'left' ? 'Left' : 'Right'} stick`)
    return buttons.length ? [`${label} ${buttons.join('/')}`] : []
  }) : []
  const touch = gameTouchControls(map, supportsJump)
  return [keyboard.length ? `Keyboard · ${keyboard.join(' · ')}` : '', gamepad.length ? `Gamepad · ${gamepad.join(' · ')}` : '',
    allowsGameInputDevice(source, 'touch', map, supportsJump) && Object.values(touch).some(Boolean)
      ? 'Touch · use the on-screen controls' : ''].filter(Boolean).join('   |   ')
    || 'No gameplay controls assigned.'
}
