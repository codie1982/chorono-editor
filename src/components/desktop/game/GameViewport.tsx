'use client'

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import type { GameActorFrame, GameFrame } from '@/lib/game/runtime'
import type { Level } from '@/lib/game/types'
import { GAME_COMPOSITION_DRAG_TYPE, type GameCompositionOption, type GamePlacement } from './gameAuthoring'
import styles from './gameWorkspace.module.css'

export type GameVisualRenderer = (compositionId: string, timeMs: number) => ReactNode

/** Adapt resolved source objects to the same visual shape as an isolated runtime frame. */
function authoredActors(level: Level): readonly GameActorFrame[] {
  return level.entities.map(entity => {
    const visual = entity.components.find(component => component.type === 'visual2d')
    const box = entity.components.find(component => component.type === 'boxCollider2d')
    const sensor = entity.components.find(component => component.type === 'trigger2d')
    const { scaleX, scaleY } = entity.transform
    /** Sizes in the snapshot are world-aligned design units, with scale already applied. */
    const size = (shape: { width: number; height: number }) => ({ width: shape.width * Math.abs(scaleX), height: shape.height * Math.abs(scaleY) })
    return { id: entity.id, name: entity.name, ...entity.transform,
      compositionId: visual?.compositionId, collider: box && size(box), trigger: sensor && size(sensor),
      isPlayer: entity.components.some(component => component.type === 'player2d'),
    }
  })
}

/** Place a named object at its world center. Game debug geometry is separate from the artwork transform. */
function ViewportActor({ actor, previous, alpha, label, selected, target, showDebug, canSelect, composition, timeMs, renderVisual, onSelect }: {
  actor: GameActorFrame; previous?: GameActorFrame; alpha: number; label: string
  selected: boolean; target: boolean; showDebug: boolean; canSelect: boolean; composition?: GameCompositionOption
  timeMs: number; renderVisual?: GameVisualRenderer; onSelect(): void
}) {
  const x = previous ? previous.x + (actor.x - previous.x) * alpha : actor.x
  const y = previous ? previous.y + (actor.y - previous.y) * alpha : actor.y
  const visual = actor.compositionId && renderVisual?.(actor.compositionId, timeMs)
  const width = composition?.width ?? 96
  const height = composition?.height ?? 96
  const doorAngle = actor.doorAngleDegrees ?? 0
  const visualStyle: CSSProperties = { width, height, transform: `translate(-50%, -50%) rotate(${actor.rotation + doorAngle}deg) scale(${actor.scaleX}, ${actor.scaleY})` }
  const size = actor.collider ?? actor.trigger ?? { width: 20, height: 20 }
  return <div className={styles.actor} style={{ left: x, top: y }} data-selected={selected} data-target={target} data-player={actor.isPlayer}>
    {visual && <div className={styles.visual} style={visualStyle}>{visual}</div>}
    {actor.collider && (showDebug || !visual) && <div className={styles.collider} style={actor.collider} aria-hidden="true" />}
    {actor.trigger && (showDebug || !visual) && <div className={styles.trigger} style={actor.trigger} aria-hidden="true" />}
    {!visual && actor.doorProgress !== undefined && <div className={styles.door} aria-hidden="true"
      style={{ width: actor.collider?.width ?? previous?.collider?.width ?? 48, transform: `translate(-50%, -50%) rotate(${doorAngle}deg)` }} />}
    {!visual && !actor.collider && !actor.trigger && <div className={styles.marker} aria-hidden="true" />}
    {canSelect && <button type="button" className={styles.actorTarget} style={{ width: Math.max(24, size.width), height: Math.max(24, size.height) }}
      aria-label={`Select ${label}`} aria-pressed={selected} onClick={onSelect} />}
    {(selected || target) && <span className={styles.actorLabel} aria-hidden="true">{label}</span>}
  </div>
}

/** Fit the isolated 2D world within the viewport, mapping drops back into world design units. */
export function GameViewport({ level, frame, timeMs, interpolate, showDebug, selectedId, compositions, renderVisual, onSelect, onPlaceVisual }: {
  level: Level; frame?: GameFrame; timeMs: number; interpolate: boolean; showDebug: boolean; selectedId?: string
  compositions: readonly GameCompositionOption[]; renderVisual?: GameVisualRenderer
  onSelect(id?: string): void; onPlaceVisual(composition: GameCompositionOption, placement: GamePlacement): void
}) {
  const host = useRef<HTMLDivElement>(null)
  const [available, setAvailable] = useState({ width: 0, height: 0 })
  const [dragging, setDragging] = useState(false)

  useEffect(() => {
    const view = host.current
    if (!view) return
    /** Leave a selection margin around the fitted level without changing its coordinate space. */
    const measure = () => setAvailable({ width: Math.max(0, view.clientWidth - 28), height: Math.max(0, view.clientHeight - 28) })
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(view)
    return () => observer.disconnect()
  }, [])

  const width = frame?.width ?? level.width
  const height = frame?.height ?? level.height
  const scale = Math.min(available.width / width, available.height / height, 2)
  const actors = frame?.actors ?? authoredActors(level)

  return <div ref={host} className={styles.viewport} data-dragging={dragging} onClick={event => {
    if (event.currentTarget === event.target && !frame) onSelect()
  }}>
    {scale > 0 && <div className={styles.stage} style={{ width: width * scale, height: height * scale }}
      onDragOver={event => {
        if (frame || !event.dataTransfer.types.some(type => type === GAME_COMPOSITION_DRAG_TYPE || type === 'text/plain')) return
        event.preventDefault()
        event.dataTransfer.dropEffect = 'copy'
        setDragging(true)
      }} onDragLeave={event => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false)
      }} onDrop={event => {
        setDragging(false)
        if (frame) return
        const id = event.dataTransfer.getData(GAME_COMPOSITION_DRAG_TYPE) || event.dataTransfer.getData('text/plain')
        const composition = compositions.find(item => item.id === id)
        if (!composition) return
        event.preventDefault()
        const bounds = event.currentTarget.getBoundingClientRect()
        const x = Math.max(0, Math.min(width, (event.clientX - bounds.left) / scale))
        const y = Math.max(0, Math.min(height, (event.clientY - bounds.top) / scale))
        onPlaceVisual(composition, { x, y })
      }}>
      <div className={styles.world} style={{ width, height, transform: `scale(${scale})` }} onClick={event => {
        if (event.currentTarget === event.target && !frame) onSelect()
      }}>
        {actors.map((actor, index) => {
          if (actor.hidden) return null
          const old = frame?.previousActors[index]
          const composition = compositions.find(item => item.id === actor.compositionId)
          return <ViewportActor key={actor.id} actor={actor} previous={interpolate && old?.id === actor.id ? old : undefined}
            alpha={frame?.alpha ?? 1} label={actor.name} selected={!frame && actor.id === selectedId} target={frame?.targetId === actor.id}
            canSelect={!frame} showDebug={showDebug} composition={composition} timeMs={timeMs} renderVisual={renderVisual}
            onSelect={() => onSelect(actor.id)} />
        })}
      </div>
    </div>}
  </div>
}
