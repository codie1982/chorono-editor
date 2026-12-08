'use client'

import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { GAME_INPUT_ACTIONS, GAME_KEY_BINDINGS_MAX, isBindableGameInputCode, type GameInputAction, type GameInputMap } from '@/lib/game/input/gameInputMap'
import styles from './gameInputSettings.module.css'

type KeyboardMap = GameInputMap['keyboard']
type KeyCapture = { action: GameInputAction; oldCode?: string; conflict?: { code: string; action: GameInputAction } }

/** Label physical codes using familiar keycap names where the meaning is stable. */
function keyLabel(code: string): string {
  return code.replace(/^Key([A-Z])$/, '$1').replace(/^Digit([0-9])$/, '$1').replace(/^Arrow(Left|Right|Up|Down)$/, '$1 Arrow')
}

/** Edit keyboard keys in a focused listener. Changes stay in the settings
 * draft. Replacing a conflicting key moves it between actions atomically. */
export function GameKeyboardBindings({ bindings, labels, disabled, onChange }: {
  bindings: KeyboardMap
  labels: Readonly<Record<GameInputAction, string>>
  disabled: boolean
  onChange(bindings: KeyboardMap): void
}) {
  const origin = useRef<HTMLButtonElement | null>(null)
  const capturePanel = useRef<HTMLDivElement>(null)
  const listenTarget = useRef<HTMLParagraphElement>(null)
  const [capture, setCapture] = useState<KeyCapture>()
  const [message, setMessage] = useState('')
  const conflict = capture?.conflict

  // The capture target and resolution buttons own focus. Closing Settings and
  // switching tabs unmount this owner, and OS focus loss disarms it as well.
  useEffect(() => {
    if (!capture) return
    const cancelOnBlur = () => { setCapture(undefined); setMessage('Key capture canceled.') }
    window.addEventListener('blur', cancelOnBlur)
    if (capture.conflict) capturePanel.current?.querySelector('button')?.focus()
    else listenTarget.current?.focus()
    return () => window.removeEventListener('blur', cancelOnBlur)
  }, [capture])

  /** Finish the capture and return focus to the same binding slot. */
  const finish = (notice: string) => {
    setCapture(undefined)
    setMessage(notice)
    origin.current?.focus()
  }

  /** Add or replace one key. Keep the surrounding binding order unchanged. */
  const assign = (target: KeyCapture, code: string) => {
    const pressed = bindings[target.action] ?? []
    const keys = target.oldCode ? pressed.map(key => key === target.oldCode ? code : key) : [...pressed, code]
    const next = { ...bindings, [target.action]: keys }
    if (target.conflict) {
      const previous = bindings[target.conflict.action] ?? []
      next[target.conflict.action] = previous.filter(key => key !== code)
    }
    onChange(next)
    finish(`${keyLabel(code)} is mapped to ${labels[target.action]}.`)
  }

  /** Escalate a conflict to explicit confirmation without changing the draft. */
  const offer = (target: KeyCapture, code: string) => {
    if (code === target.oldCode || bindings[target.action]?.includes(code)) {
      finish(`${keyLabel(code)} is already mapped to ${labels[target.action]}.`)
      return
    }
    const action = GAME_INPUT_ACTIONS.find(item => item !== target.action && bindings[item]?.includes(code))
    if (action) setCapture({ ...target, conflict: { action, code } })
    else assign(target, code)
  }

  /** Capture raw physical codes only while the listening target has focus. */
  const listen = (event: KeyboardEvent<HTMLParagraphElement>) => {
    if (!capture || event.key === 'Tab' || event.nativeEvent.isComposing) return
    event.preventDefault()
    event.stopPropagation()
    if (event.repeat) return
    if (!isBindableGameInputCode(event.code)) { setMessage('Choose a supported physical key.'); return }
    offer(capture, event.code)
  }

  /** Focus ownership starts on the clicked binding or Add key button. */
  const start = (button: HTMLButtonElement, action: GameInputAction, oldCode?: string) => {
    origin.current = button
    setMessage('')
    setCapture({ action, oldCode })
  }

  return <>
    <div ref={capturePanel} className={styles.capture} hidden={!capture} onBlur={event => {
      if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setCapture(undefined)
    }} onKeyDownCapture={event => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      finish('Key capture canceled.')
    }}>
      {capture && conflict && <>
        <p role="alert">{keyLabel(conflict.code)} is mapped to {labels[conflict.action]}. Move it to {labels[capture.action]}?</p>
        <div className={styles.controls}>
          <button type="button" className="desktop-project-button" onClick={() => finish('Binding kept.')}>Keep current binding</button>
          <button type="button" className="desktop-project-button" onClick={() => assign(capture, conflict.code)}>Replace binding</button>
        </div>
      </>}
      {capture && !conflict && <>
        <p ref={listenTarget} tabIndex={-1} onKeyDown={listen}>Press a key for {labels[capture.action]}. Escape cancels.</p>
        <div className={styles.controls}>
          <button type="button" className="desktop-project-button" onClick={() => offer(capture, 'Escape')}>Bind Escape</button>
          <button type="button" className="desktop-project-button" onClick={() => finish('Key capture canceled.')}>Cancel listen</button>
        </div>
      </>}
    </div>
    <ul className={styles.rows} aria-label="Keyboard bindings">
      {GAME_INPUT_ACTIONS.map(action => {
        const codeList = bindings[action] ?? []
        return <li key={action} className={styles.row} tabIndex={-1}>
          <span className={styles.action}>{labels[action]}</span>
          <div className={styles.controls}>
            {codeList.map((code, index) => <div key={index} className={styles.keycap}>
              <button type="button" aria-label={`Change ${labels[action]} binding ${keyLabel(code)}`} disabled={disabled}
                onClick={event => start(event.currentTarget, action, code)}>{keyLabel(code)}</button>
              <button type="button" aria-label={`Remove ${labels[action]} binding ${keyLabel(code)}`} disabled={disabled}
                onClick={event => {
                  const row = event.currentTarget.closest('li')
                  const addKey = row?.querySelector<HTMLButtonElement>('[data-add-key]')
                  // If the row was full, Add key becomes enabled on the next render.
                  if (addKey?.disabled) row?.focus()
                  else addKey?.focus()
                  onChange({ ...bindings, [action]: codeList.filter(key => key !== code) })
                  setMessage(`${keyLabel(code)} was removed from ${labels[action]}.`)
                }}><span aria-hidden="true">×</span></button>
            </div>)}
            <button type="button" className="desktop-project-button" data-add-key aria-label={`Add key for ${labels[action]}`}
              disabled={disabled || codeList.length >= GAME_KEY_BINDINGS_MAX}
              onClick={event => start(event.currentTarget, action)}>+ Key</button>
          </div>
        </li>
      })}
    </ul>
    <p className={styles.hint} role="status">{message || 'Select a binding to listen for a replacement, or add another key.'}</p>
  </>
}
