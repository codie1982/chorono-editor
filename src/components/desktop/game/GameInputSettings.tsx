'use client'

import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import ScrubInput from '@/components/inputs/ScrubInput'
import {
  DEFAULT_GAME_INPUT_MAP, GAME_INPUT_ACTIONS, GAMEPAD_SENSITIVITY_MAX, GAMEPAD_SENSITIVITY_MIN,
  GAMEPAD_STANDARD_BUTTONS, GAMEPAD_STICK_DEAD_ZONE_MAX, sameGameInputMap, type GameInputAction, type GameInputMap,
} from '@/lib/game/input/gameInputMap'
import { GameInputTest } from './GameInputTest'
import { GameKeyboardBindings } from './GameKeyboardBindings'
import { GameMovementBindings } from './GameSetupFields'
import setup from './gameSetup.module.css'
import styles from './gameInputSettings.module.css'

const devices = ['keyboard', 'gamepad', 'touch'] as const
type Device = typeof devices[number]
const deviceLabels = { keyboard: 'Keyboard', gamepad: 'Gamepad', touch: 'Touch' } as const
const actionLabels: Record<GameInputAction, string> = {
  'move-left': 'Move left', 'move-right': 'Move right', 'move-up': 'Move up', 'move-down': 'Move down',
  jump: 'Jump', interact: 'Interact', pause: 'Pause',
}
const touchLabels = { stick: 'Show directional controls', jump: 'Show Jump button', interact: 'Show Interact button', pause: 'Show Pause button' } as const
const touchControls = ['stick', 'jump', 'interact', 'pause'] as const

/** Author standard gamepad inputs. Request confirmation before moving a
 * physical button to another action, keeping one owner per button. */
function GamepadBindings({ mapping, disabled, onChange }: {
  mapping: GameInputMap['gamepad']; disabled: boolean
  onChange(mapping: GameInputMap['gamepad']): void
}) {
  const [conflict, setConflict] = useState<{ action: GameInputAction; previous: GameInputAction; button: number }>()
  const conflictTarget = useRef<HTMLButtonElement>(null)
  const select = useRef<HTMLSelectElement | null>(null)
  useEffect(() => { if (conflict) conflictTarget.current?.focus() }, [conflict])

  /** Dismiss the confirmation and return to the same mapping control. */
  const closeConflict = () => {
    setConflict(undefined)
    select.current?.focus()
  }

  /** Assign or clear one mapping and move a conflicting binding when confirmed. */
  const assign = (action: GameInputAction, button?: number, previous?: GameInputAction) => {
    const buttons = { ...mapping.buttons }
    if (previous) delete buttons[previous]
    if (button === undefined) delete buttons[action]
    else buttons[action] = button
    onChange({ ...mapping, buttons })
  }

  return <>
    <label className={setup.control}><span>Move · Analog stick</span>
      <select aria-label="Move analog stick" value={mapping.stick} disabled={disabled} onChange={event => {
        const stick = event.currentTarget.value as GameInputMap['gamepad']['stick']
        onChange({ ...mapping, stick })
      }}>
        <option value="left">Left stick</option><option value="right">Right stick</option><option value="none">Unassigned</option>
      </select>
    </label>
    {conflict && <div className={styles.capture} onKeyDown={event => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      closeConflict()
    }}>
      <p role="alert">{GAMEPAD_STANDARD_BUTTONS[conflict.button]} is mapped to {actionLabels[conflict.previous]}. Move it to {actionLabels[conflict.action]}?</p>
      <div className={styles.controls}>
        <button ref={conflictTarget} type="button" className="desktop-project-button" onClick={closeConflict}>Keep current binding</button>
        <button type="button" className="desktop-project-button" onClick={() => {
          assign(conflict.action, conflict.button, conflict.previous)
          closeConflict()
        }}>Replace binding</button>
      </div>
    </div>}
    <ul className={styles.rows} aria-label="Gamepad button bindings">
      {GAME_INPUT_ACTIONS.map(action => <li key={action}>
        <label className={`${setup.control} ${styles.row}`}><span className={styles.action}>{actionLabels[action]}</span>
          <select aria-label={`${actionLabels[action]} gamepad binding`} value={mapping.buttons[action] ?? ''} disabled={disabled}
            onChange={event => {
              const control = event.currentTarget
              const button = control.value === '' ? undefined : Number(control.value)
              const previous = button === undefined ? undefined : GAME_INPUT_ACTIONS.find(item => item !== action && mapping.buttons[item] === button)
              if (!previous || button === undefined) { setConflict(undefined); assign(action, button); return }
              select.current = control
              setConflict({ action, previous, button })
            }}>
            <option value="">Unassigned</option>
            {GAMEPAD_STANDARD_BUTTONS.map((label, index) => <option value={index} key={label}>{label}</option>)}
          </select>
        </label>
      </li>)}
    </ul>
  </>
}

/** Display and edit a Game's versioned device bindings. Keep built-in
 * controls faithful for older projects until the user adopts a custom map. */
export function GameInputSettings({ input, savedInput, active, sideScroller, levelName, disabled, onChange }: {
  input?: GameInputMap; savedInput?: GameInputMap; active: boolean; sideScroller: boolean; levelName?: string; disabled: boolean
  onChange(input?: GameInputMap): void
}) {
  const id = useId()
  const [device, setDevice] = useState<Device>('keyboard')
  const [revision, setRevision] = useState(0)
  const [testOpen, setTestOpen] = useState(false)
  const testHost = useRef<HTMLDivElement>(null)
  const focusOnTestOpen = useRef(false)
  const focusOnModeChange = useRef(false)
  const selectedTab = useRef<HTMLButtonElement>(null)
  const customize = useRef<HTMLButtonElement>(null)
  const custom = input !== undefined
  useEffect(() => {
    if (!focusOnModeChange.current) return
    focusOnModeChange.current = false
    if (custom) selectedTab.current?.focus()
    else customize.current?.focus()
  }, [custom])
  useEffect(() => {
    if (!active || !testOpen || !focusOnTestOpen.current) return
    focusOnTestOpen.current = false
    testHost.current?.querySelector('button')?.focus()
  }, [active, testOpen])

  /** Keep arrow-key navigation inside the device tabs. Tab enters the pane. */
  const navigate = (event: KeyboardEvent<HTMLButtonElement>) => {
    const index = devices.indexOf(device)
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? devices.length - 1
      : event.key === 'ArrowLeft' ? (index + devices.length - 1) % devices.length
        : event.key === 'ArrowRight' ? (index + 1) % devices.length : -1
    if (next < 0) return
    event.preventDefault()
    setDevice(devices[next])
    event.currentTarget.parentElement?.querySelectorAll('button')[next]?.focus()
  }

  const testButton = <button type="button" className="desktop-project-button" aria-expanded={testOpen} aria-controls={`${id}-test`}
    disabled={disabled} onClick={() => {
      focusOnTestOpen.current = !testOpen
      setTestOpen(!testOpen)
    }}>Test Input</button>
  const inputTest = active && testOpen ? <div ref={testHost} className={styles.testHost} id={`${id}-test`}>
    <GameInputTest scope={{ map: input, source: !input ? 'Built-in' : sameGameInputMap(input, savedInput) ? 'Saved' : 'Draft',
      sideScroller, levelName }} disabled={disabled} />
  </div> : null

  if (!input) return <div className={styles.layout}>
    <div className={setup.settingsCard}>
      <div className={styles.testHeading}><h4>Built-in controls{sideScroller ? ' · Side Scroller' : ' · Top Down'}</h4>{testButton}</div>
      <GameMovementBindings sideScroller={sideScroller} />
      <button ref={customize} type="button" className="desktop-project-button" disabled={disabled} onClick={() => {
        focusOnModeChange.current = true
        onChange(DEFAULT_GAME_INPUT_MAP)
      }}>Customize controls</button>
    </div>
    {inputTest}
  </div>

  const changeGamepad = (change: Partial<GameInputMap['gamepad']>) => onChange({ ...input, gamepad: { ...input.gamepad, ...change } })

  return <div className={styles.layout}>
    <div className={styles.grid}>
      <div className={setup.settingsCard}>
        <div className={styles.testHeading}>
          <div className={styles.heading}><h4>Action Map</h4><span>Gameplay</span></div>
          {testButton}
        </div>
        <div className={styles.tabs} role="tablist" aria-label="Device bindings">
          {devices.map(item => <button ref={item === device ? selectedTab : undefined} type="button" role="tab" id={`${id}-${item}`} key={item} aria-selected={item === device}
            aria-controls={`${id}-bindings`} tabIndex={item === device ? 0 : -1}
            onClick={() => setDevice(item)} onKeyDown={navigate}>{deviceLabels[item]}</button>)}
        </div>
        <div className={styles.devicePanel} id={`${id}-bindings`} role="tabpanel" aria-labelledby={`${id}-${device}`}>
          {!input.devices[device] && <p className={styles.hint}>{deviceLabels[device]} is disabled for this Game.</p>}
          {active && device === 'keyboard' && <GameKeyboardBindings key={revision} bindings={input.keyboard} labels={actionLabels} disabled={disabled}
            onChange={keyboard => onChange({ ...input, keyboard })} />}
          {active && device === 'gamepad' && <GamepadBindings key={revision} mapping={input.gamepad} disabled={disabled}
            onChange={gamepad => onChange({ ...input, gamepad })} />}
          {device === 'touch' && <div className={styles.checks}>
            {touchControls.map(control => <label key={control}>
              <input type="checkbox" checked={input.touch[control]} disabled={disabled} onChange={event =>
                onChange({ ...input, touch: { ...input.touch, [control]: event.currentTarget.checked } })} />{touchLabels[control]}
            </label>)}
            <p className={styles.hint}>Vertical movement and Jump follow the active level’s physics preset.</p>
          </div>}
        </div>
      </div>
      <div className={styles.devicePanel}>
        <div className={setup.settingsCard}>
          <h4>Enabled devices</h4>
          <div className={styles.checks}>
            {devices.map(item => <label key={item}>
              <input type="checkbox" checked={input.devices[item]} disabled={disabled} onChange={event =>
                onChange({ ...input, devices: { ...input.devices, [item]: event.currentTarget.checked } })} />{deviceLabels[item]}
            </label>)}
          </div>
        </div>
        <div className={setup.settingsCard} key={revision}>
          <h4>Gamepad calibration</h4>
          <div className={setup.control}><span>Dead zone</span>
            <ScrubInput value={input.gamepad.deadZone} fieldLabel="Dead zone" min={0} max={GAMEPAD_STICK_DEAD_ZONE_MAX}
              step={0.01} resetValue={DEFAULT_GAME_INPUT_MAP.gamepad.deadZone} disabled={disabled} clampInput={false}
              onChange={deadZone => changeGamepad({ deadZone })} />
          </div>
          <div className={setup.control}><span>Sensitivity</span>
            <ScrubInput value={input.gamepad.sensitivity} fieldLabel="Sensitivity" min={GAMEPAD_SENSITIVITY_MIN}
              max={GAMEPAD_SENSITIVITY_MAX} step={0.1} resetValue={DEFAULT_GAME_INPUT_MAP.gamepad.sensitivity} disabled={disabled}
              clampInput={false} onChange={sensitivity => changeGamepad({ sensitivity })} />
          </div>
          <label className={styles.check}>
            <input type="checkbox" checked={input.gamepad.invertY} disabled={disabled} onChange={event =>
              changeGamepad({ invertY: event.currentTarget.checked })} />Invert stick Y
          </label>
        </div>
      </div>
    </div>
    {inputTest}
    <div className={styles.controls}>
      <button type="button" className="desktop-project-button" disabled={disabled} onClick={() => {
        onChange(DEFAULT_GAME_INPUT_MAP); setRevision(value => value + 1)
      }}>Reset input defaults</button>
      <button type="button" className="desktop-project-button" disabled={disabled} onClick={() => {
        focusOnModeChange.current = true
        onChange(undefined)
      }}>Use built-in controls</button>
    </div>
  </div>
}
