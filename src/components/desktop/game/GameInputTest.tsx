'use client'

import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { GAME_INPUT_SOURCE_LABELS, gameInputHelp, gameTouchControls } from '@/lib/game/input/inputPresentation'
import { GAME_STEP_HZ } from '@/lib/game/runtime/GameClock'
import { GameInputTraceTable } from './GameInputTraceTable'
import { useGameInputTest, type GameInputTestScope } from './useGameInputTest'
import styles from './gameInputSettings.module.css'

const directions = [
  { label: 'Left', x: -1, y: 0 }, { label: 'Right', x: 1, y: 0 },
  { label: 'Up', x: 0, y: -1 }, { label: 'Down', x: 0, y: 1 },
] as const
const touchActions = [
  { id: 'jump', label: 'Jump', trigger: 'touchJump' },
  { id: 'interact', label: 'Interact', trigger: 'touchInteract' },
  { id: 'pause', label: 'Pause', trigger: 'touchPause' },
] as const

/** Exercise the current settings through the full Game input resolver without
 * creating an Actor or Game world. An explicit Start owns capture focus. */
export function GameInputTest({ scope, disabled }: { scope: GameInputTestScope; disabled: boolean }) {
  const well = useRef<HTMLDivElement>(null)
  const startButton = useRef<HTMLButtonElement>(null)
  const touchDirections = useRef(new Map<number, { x: number; y: number }>())
  const hintId = useId()
  const [error, setError] = useState<string>()
  const test = useGameInputTest()
  const stopRun = test.stop
  const view = test.view
  const active = view?.running ?? false
  const pinned = view?.scope ?? scope
  const touch = gameTouchControls(pinned.map, pinned.sideScroller)
  const keyboardEnabled = pinned.map?.devices.keyboard !== false
  const gamepadEnabled = pinned.map?.devices.gamepad ?? pinned.sideScroller

  /** Forget per-pointer state and release the fixed-clock test once. */
  const stop = useCallback((status?: string, restoreFocus = false) => {
    touchDirections.current.clear()
    stopRun(status)
    if (restoreFocus) startButton.current?.focus()
  }, [stopRun])

  useEffect(() => {
    if (!active) return
    const onBlur = () => stop('Capture stopped after focus was lost.')
    const onHidden = () => { if (document.hidden) onBlur() }
    window.addEventListener('blur', onBlur)
    document.addEventListener('visibilitychange', onHidden)
    return () => {
      window.removeEventListener('blur', onBlur)
      document.removeEventListener('visibilitychange', onHidden)
    }
  }, [active, stop])

  /** Start from authored numbers after field blur validates their local drafts. */
  const start = () => {
    const invalid = well.current?.closest('[data-game-input-settings]')?.querySelector<HTMLElement>('[aria-invalid="true"]')
    if (invalid) {
      setError('Correct the highlighted calibration setting before starting the test.')
      invalid.focus()
      return
    }
    setError(undefined)
    test.start(scope)
    well.current?.focus()
  }

  /** Use the same held directional behavior as Game Preview. Opposite touch
   * controls cancel and pointer releases affect only their own direction. */
  const updateTouch = (pointer: number, direction?: { x: number; y: number }) => {
    const input = test.activeInput()
    if (!input) return
    const held = touchDirections.current
    if (direction) held.set(pointer, direction)
    else held.delete(pointer)
    let x = 0, y = 0
    held.forEach(d => { x += d.x; y += d.y })
    input.setTouchMove(Math.sign(x), Math.sign(y))
  }

  return <div className={styles.testPanel} role="region" aria-label="Test Input monitor" onBlur={event => {
    if (!event.currentTarget.contains(event.relatedTarget)) stop('Capture stopped after focus left the test.')
    else if (well.current && event.target === well.current && !well.current.contains(event.relatedTarget)) {
      test.activeInput()?.clear()
      touchDirections.current.clear()
    }
  }}>
    <div className={styles.testToolbar}>
      <div className={styles.controls}>
        <button ref={startButton} type="button" className="desktop-project-button" disabled={disabled}
          aria-disabled={active || undefined} onClick={() => { if (!active) start() }}>Start Capture</button>
        <button type="button" className="desktop-project-button" disabled={!active}
          onClick={() => stop('Capture stopped.', true)}>Stop Capture</button>
        <button type="button" className="desktop-project-button" disabled={!view?.rows.length} onClick={test.clearTrace}>Clear Trace</button>
      </div>
      <p className={styles.hint}>{view && !active ? 'Last capture · ' : ''}{pinned.source} controls · {pinned.levelName ?? 'New levels'} · {pinned.sideScroller ? 'Side Scroller' : 'Top Down'} · {GAME_STEP_HZ} Hz</p>
    </div>
    {(error || view?.error) && <p role="alert" className={styles.testError}>{error ?? view?.error}</p>}
    <div ref={well} className={styles.testWell} tabIndex={active ? 0 : -1} role="group" aria-label="Input capture area"
      aria-describedby={hintId} data-capturing={active ? '' : undefined} onKeyDown={event => {
        const input = test.activeInput()
        if (!input || event.target !== event.currentTarget || event.defaultPrevented || event.nativeEvent.isComposing
          || event.altKey || event.ctrlKey || event.metaKey) return
        if (event.key === 'Escape' && !input.acceptsKey(event.code)) {
          event.preventDefault()
          event.stopPropagation()
          stop('Capture stopped.', true)
          return
        }
        if (!input.press(event.code, event.repeat)) return
        event.preventDefault()
        event.stopPropagation()
      }} onKeyUp={event => {
        if (!test.activeInput()?.release(event.code) || event.target !== event.currentTarget) return
        event.preventDefault()
        event.stopPropagation()
      }}>
      <strong role="status">{view?.status ?? 'Capture ready.'}</strong>
      <p id={hintId} className={styles.hint}>{active
        ? 'Send keyboard input here. Tab moves focus. Pause appears in the trace.'
        : 'Start to test the current settings without starting a game.'}</p>
      {active && <p className={styles.hint}>{gameInputHelp(pinned.map, pinned.sideScroller)}</p>}
      {Object.values(touch).some(Boolean) && <div className={styles.controls} role="group" aria-label="Test touch controls">
        {touch.movement && directions.filter(direction => !pinned.sideScroller || direction.y === 0).map((direction, index) =>
          <button type="button" key={direction.label} className="desktop-project-button" disabled={!active} aria-label={`Test Move ${direction.label.toLowerCase()}`}
            onPointerDown={event => {
              if (event.button !== 0) return
              event.preventDefault()
              event.currentTarget.setPointerCapture?.(event.pointerId)
              updateTouch(event.pointerId, direction)
            }} onPointerUp={event => updateTouch(event.pointerId)} onPointerCancel={event => updateTouch(event.pointerId)}
            onLostPointerCapture={event => updateTouch(event.pointerId)} onKeyDown={event => {
              if (event.key !== ' ' && event.key !== 'Enter') return
              event.preventDefault()
              if (!event.repeat) updateTouch(-1 - index, direction)
            }} onKeyUp={event => {
              if (event.key === ' ' || event.key === 'Enter') updateTouch(-1 - index)
            }} onBlur={() => updateTouch(-1 - index)}>{direction.label}</button>)}
        {touchActions.filter(action => touch[action.id]).map(action => <button type="button" key={action.id}
          className="desktop-project-button" aria-label={`Test ${action.label}`} disabled={!active}
          onKeyDown={event => { if (event.repeat && (event.key === ' ' || event.key === 'Enter')) event.preventDefault() }}
          onClick={() => test.activeInput()?.[action.trigger]()}>{action.label}</button>)}
      </div>}
    </div>
    <dl className={styles.testReadouts} aria-label="Input values and devices">
      <div><dt>Move (x, y)</dt><dd>{view?.movement ?? '0, 0'}</dd></div>
      <div><dt>Active device</dt><dd>{view?.device ? GAME_INPUT_SOURCE_LABELS[view.device] : '—'}</dd></div>
      <div><dt>Keyboard</dt><dd>{keyboardEnabled ? 'Enabled' : 'Disabled'}</dd></div>
      <div><dt>Touch</dt><dd>{pinned.map?.devices.touch === false ? 'Disabled' : Object.values(touch).some(Boolean) ? 'Enabled' : 'No controls'}</dd></div>
      <div><dt>Gamepad</dt><dd>{gamepadEnabled ? view?.pad?.connection ?? (active ? 'No standard controller detected' : 'Enabled') : 'Disabled'}</dd></div>
      <div><dt>Last sampled tick</dt><dd>{view?.tick ?? '—'}</dd></div>
      {view?.pad && <>
        <div><dt>Raw stick (x, y)</dt><dd>{view.pad.raw}</dd></div>
        <div><dt>Calibrated move (x, y)</dt><dd>{view.pad.calibrated}</dd></div>
      </>}
    </dl>
    <GameInputTraceTable rows={view?.rows ?? []} />
  </div>
}
