'use client'

import { useEffect, useRef, useState } from 'react'
import { WelcomeIcon } from '@/components/welcome/WelcomeIcon'
import { GAME_STEP_HZ } from '@/lib/game/runtime/GameClock'
import type { GameBehaviorEvent } from '@/lib/game/runtime'
import type { Level } from '@/lib/game/types'
import { GameViewport, type GameVisualRenderer } from './GameViewport'
import type { GameCompositionOption, GamePlacement } from './gameAuthoring'
import { useGamePreview, type GamePreviewFactory } from './useGamePreview'
import styles from './gameWorkspace.module.css'

const directions = [
  { name: 'up', glyph: '↑', x: 0, y: -1 },
  { name: 'left', glyph: '←', x: -1, y: 0 },
  { name: 'down', glyph: '↓', x: 0, y: 1 },
  { name: 'right', glyph: '→', x: 1, y: 0 },
] as const

/** Expose preview transport, game input and debug information alongside the isolated viewport. */
export function GamePreview({ level, levels, prepare, selectedId, compositions, renderVisual, issues, onSelect, onPlaceVisual, onActiveChange, onExport }: {
  level: Level; levels: readonly Level[]; prepare: GamePreviewFactory; selectedId?: string
  compositions: readonly GameCompositionOption[]; renderVisual?: GameVisualRenderer
  issues: readonly string[]; onExport?(): void
  onSelect(id?: string): void; onPlaceVisual(composition: GameCompositionOption, placement: GamePlacement): void; onActiveChange(active: boolean): void
}) {
  const preview = useGamePreview(onActiveChange)
  const viewport = useRef<HTMLDivElement>(null)
  const transport = useRef<HTMLButtonElement>(null)
  const touches = useRef(new Map<number, { x: number; y: number }>())
  const [showDebug, setShowDebug] = useState(true)
  const [input, setInput] = useState({ x: 0, y: 0 })
  const keys = useRef(new Map<string, { x: number; y: number }>())
  const active = preview.mode !== 'stopped'
  const running = preview.mode === 'playing'
  const target = preview.frame?.actors.find(actor => actor.id === preview.frame?.targetId)
  const lastEvent = preview.lastEvent
  const eventTarget = preview.frame?.actors.find(actor => actor.id === lastEvent?.targetId)
  const tick = preview.frame?.tick ?? 0
  const activeLevel = levels.find(item => item.id === preview.levelId) ?? level
  const hint = preview.trace.findLast(item => item.levelId === preview.levelId && item.event.kind === 'hint' && tick - item.event.tick <= 150)?.event

  /** Reflect the current input in the Debug panel. The session owns aggregation for movement. */
  const updateInputDisplay = () => {
    let x = 0, y = 0
    for (const direction of [...Array.from(keys.current.values()), ...Array.from(touches.current.values())]) {
      x += direction.x
      y += direction.y
    }
    setInput({ x: Math.sign(x), y: Math.sign(y) })
  }

  /** Forget held keys and touch directions on blur, stop and focus transfer out of the viewport. */
  const clear = () => {
    keys.current.clear()
    touches.current.clear()
    preview.session.current?.input.clear()
    setInput({ x: 0, y: 0 })
  }

  /** Keep per-pointer direction so multi-touch controls can produce diagonals. */
  const setTouch = (id: number, direction?: { x: number; y: number }) => {
    if (direction) touches.current.set(id, direction)
    else touches.current.delete(id)
    let x = 0, y = 0
    touches.current.forEach(touch => { x += touch.x; y += touch.y })
    preview.session.current?.input.setTouchMove(Math.sign(x), Math.sign(y))
    updateInputDisplay()
  }

  /** Handle the editor-facing Stop action and return focus to the repeatable Play button. */
  const stop = () => {
    clear()
    preview.stop()
    transport.current?.focus()
  }

  useEffect(() => {
    if (!active) return
    window.addEventListener('blur', clear)
    return () => window.removeEventListener('blur', clear)
    // Session input is read through a ref and remains current across animation frames.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active])

  useEffect(() => {
    if (preview.levelId) clear()
    // Release stale pointer and keyboard directions when the running world changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preview.levelId])

  return <section className={styles.center} aria-label="Game viewport">
    <header className={styles.viewportHeader}>
      <div className={styles.viewportTitle}>
        <WelcomeIcon name="viewport" size={15} />
        <span title={activeLevel.name}>{activeLevel.name}</span>
      </div>
      <div className={styles.transport} role="group" aria-label="Game preview controls">
        <button type="button" ref={transport} className="desktop-project-button desktop-primary" onClick={() => {
          if (running) { clear(); preview.pause(); return }
          if (active) preview.resume()
          else preview.start(level.id, prepare)
          viewport.current?.focus({ preventScroll: true })
        }} disabled={!active && issues.length > 0}><WelcomeIcon name={running ? 'pause' : 'play'} size={14} />{running ? 'Pause' : active ? 'Resume' : 'Play'}</button>
        <button type="button" className="desktop-project-button" disabled={preview.mode !== 'paused'}
          onClick={preview.step}><WelcomeIcon name="stepForward" size={14} />Step</button>
        <button type="button" className="desktop-project-button" disabled={!active}
          onClick={stop}><WelcomeIcon name="stop" size={14} />Stop</button>
      </div>
      <label className={styles.debugToggle}><input type="checkbox" checked={showDebug} onChange={event => setShowDebug(event.currentTarget.checked)} /> Colliders</label>
      {onExport && <button type="button" className="desktop-project-button" disabled={active || issues.length > 0}
        onClick={onExport}>Export Web Game…</button>}
    </header>
    {(preview.error || issues.length > 0) && <p role="alert" className={styles.error}>{issues.length > 0 ? issues.join('\n') : preview.error}</p>}
    <div ref={viewport} className={styles.interactionArea} tabIndex={0} role="group" aria-label="Game input viewport"
      aria-describedby={active ? 'game-preview-input-help' : undefined} onBlur={event => {
        if (!event.currentTarget.contains(event.relatedTarget)) clear()
      }} onKeyDown={event => {
        if (!active || event.altKey || event.ctrlKey || event.metaKey) return
        if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); stop(); return }
        if (preview.session.current?.input.press(event.code)) {
          event.preventDefault(); event.stopPropagation()
          const direction = keyDirection(event.code)
          if (direction) { keys.current.set(event.code, direction); updateInputDisplay() }
        }
      }} onKeyUp={event => {
        if (preview.session.current?.input.release(event.code)) {
          event.preventDefault(); event.stopPropagation()
          if (keys.current.delete(event.code)) updateInputDisplay()
        }
      }}>
      <GameViewport level={level} frame={preview.frame} selectedId={selectedId} showDebug={showDebug}
        timeMs={(tick - (running && tick > 0 ? 1 - (preview.frame?.alpha ?? 0) : 0)) * (1000 / GAME_STEP_HZ)} interpolate={running}
        compositions={compositions} renderVisual={renderVisual} onSelect={onSelect} onPlaceVisual={onPlaceVisual} />
      {active && <div className={styles.inputControls}>
        {hint?.kind === 'hint' && <p className={styles.hint} role="status">{hint.text}</p>}
        <span id="game-preview-input-help">WASD or arrow keys to move. E to interact.</span>
        <div className={styles.touchPad} role="group" aria-label="Touch movement">
          {directions.map((direction, index) => <button type="button" key={direction.name} aria-label={`Move ${direction.name}`}
            className="desktop-project-button" onPointerDown={event => {
              if (event.button !== 0) return
              event.currentTarget.setPointerCapture?.(event.pointerId)
              setTouch(event.pointerId, direction)
            }} onPointerUp={event => setTouch(event.pointerId)} onPointerCancel={event => setTouch(event.pointerId)}
            onLostPointerCapture={event => setTouch(event.pointerId)}
            onKeyDown={event => {
              if (event.key !== ' ' && event.key !== 'Enter') return
              event.preventDefault(); event.stopPropagation(); setTouch(-1 - index, direction)
            }} onKeyUp={event => {
              if (event.key !== ' ' && event.key !== 'Enter') return
              event.preventDefault(); event.stopPropagation(); setTouch(-1 - index)
            }}><span aria-hidden="true">{direction.glyph}</span></button>)}
          <button type="button" className="desktop-project-button" onClick={() => preview.session.current?.input.pressInteract()}>Interact</button>
        </div>
      </div>}
    </div>
    {active && preview.trace.length > 0 && <details className={styles.trace}>
      <summary>Behavior trace</summary>
      <ol aria-label="Recent behavior events">
        {preview.trace.map(({ event, entityName, levelId }, index) => <li key={`${levelId}-${event.tick}-${event.kind}-${index}`}>
          <span>Tick {event.tick}</span> <span>{entityName}</span> <span>{behaviorLabel(event)}</span>
        </li>)}
      </ol>
    </details>}
    <footer className={styles.status} aria-label="Game preview status">
      {active && <span>Running instance</span>}
      <span>{running ? 'Running' : active ? 'Paused' : 'Editing'}</span>
      {preview.frame && <>
        <span>Tick {tick}</span><span>Move {input.x}, {input.y}</span>
        {preview.frame.health !== undefined && <span>Health {preview.frame.health}</span>}
        {preview.frame.droppedMs > 0 && <span>Dropped {Math.round(preview.frame.droppedMs)} ms</span>}
        {target && <span>Target {target.name}</span>}
        {lastEvent && <span className={styles.lastEvent} aria-live="polite">{lastEvent.type} {eventTarget?.name ?? lastEvent.targetId} · tick {lastEvent.tick}</span>}
      </>}
    </footer>
  </section>
}

/** Format runtime events with actionable diagnostics for rejected graph instructions. */
function behaviorLabel(event: GameBehaviorEvent): string {
  switch (event.kind) {
    case 'switch': return event.value ? 'Dial on' : 'Dial off'
    case 'doorStarted': return 'Door motion started'
    case 'doorOpened': return 'Door opened'
    case 'doorClosed': return 'Door closed'
    case 'hint': return event.text
    case 'heal': return `Healed ${event.amount} · health ${event.health}`
    case 'sound': return 'Sound requested'
    case 'levelRequest': return 'Level transition requested'
    case 'fault': return `${event.graphId}/${event.nodeId}: ${event.message}`
  }
}

/** Identify held keyboard movement for debug display. Runtime input remains the authority. */
function keyDirection(code: string) {
  if (code === 'KeyW' || code === 'ArrowUp') return directions[0]
  if (code === 'KeyA' || code === 'ArrowLeft') return directions[1]
  if (code === 'KeyS' || code === 'ArrowDown') return directions[2]
  if (code === 'KeyD' || code === 'ArrowRight') return directions[3]
}
