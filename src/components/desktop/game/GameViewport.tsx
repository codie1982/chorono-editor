'use client'

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type Dispatch, type ReactNode, type SetStateAction } from 'react'
import type { GameActorFrame, GameFrame } from '@/lib/game/runtime'
import type { GameDisplaySettings } from '@/lib/game/setup/gameSettings'
import type { Level } from '@/lib/game/types'
import type { Matrix2D } from '@/lib/geometry/Matrix2D'
import { GAME_COMPOSITION_DRAG_TYPE, type GameCompositionOption, type GamePlacement } from './gameAuthoring'
import { GAME_DEFINITION_DRAG_TYPE } from './gameLibraryCatalog'
import {
  gameFrameToDesign, gameFrameToWorld, resolveGameViewportGeometry, zoomGameEditorCamera,
  type GameEditorCamera, type GameViewportProjection, type GameViewportSize,
} from './gameViewportGeometry'
import viewportStyles from './gameViewportSettings.module.css'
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

/** Serialize the shared affine transform without changing the CSS transform origin. */
function cssMatrix(matrix: Matrix2D): string { return `matrix(${matrix.toArray().join(',')})` }

/** Present the source or isolated runtime world inside a device frame. Pan,
 * zoom, and drops use the same transforms as rendering. A running world owns
 * its input; an open paused world permits inspection without editing source. */
export function GameViewport({ level, frame, timeMs, interpolate, showDebug, showGrid, realtimeEdit, canEdit, selectedId,
  compositions, renderVisual, display, device, projection, camera, onCamera, onPresented, onSelect, onPlaceVisual, onPlaceDefinition }: {
  level: Level; frame?: GameFrame; timeMs: number; interpolate: boolean; showDebug: boolean; selectedId?: string
  showGrid: boolean; realtimeEdit: boolean; canEdit: boolean
  compositions: readonly GameCompositionOption[]; renderVisual?: GameVisualRenderer
  display: GameDisplaySettings; device: GameViewportSize; projection: GameViewportProjection; camera: GameEditorCamera
  onCamera?: Dispatch<SetStateAction<GameEditorCamera>>; onPresented?(atMs: number | null): void
  onSelect(id?: string): void; onPlaceVisual(composition: GameCompositionOption, placement: GamePlacement): void
  onPlaceDefinition?(id: string, placement: GamePlacement): void
}) {
  const host = useRef<HTMLDivElement>(null)
  const stage = useRef<HTMLDivElement>(null)
  const pan = useRef<{ id: number; x: number; y: number }>()
  const [available, setAvailable] = useState({ width: 0, height: 0 })
  const [dragging, setDragging] = useState(false)
  const [panning, setPanning] = useState(false)
  const [editTime, setEditTime] = useState(0)

  useLayoutEffect(() => {
    const element = host.current
    if (!element) return
    const view = element.ownerDocument.defaultView
    /** Leave a selection margin around the fitted level without changing its coordinate space. */
    const measure = () => {
      const width = Math.max(0, element.clientWidth - 28)
      const height = Math.max(0, element.clientHeight - 28)
      setAvailable(current => current.width === width && current.height === height ? current : { width, height })
    }
    measure()
    if (!view?.ResizeObserver) {
      view?.addEventListener('resize', measure)
      return () => view?.removeEventListener('resize', measure)
    }
    const observer = new view.ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    const doc = host.current?.ownerDocument
    const view = doc?.defaultView
    if (!realtimeEdit || !view || !doc) return
    let handle: number | undefined
    let previous: number | undefined
    /** Advance only the editor's visual sampling clock while its tab is visible. */
    const advance = (now: number) => {
      const elapsed = previous === undefined ? 0 : now - previous
      previous = now
      if (elapsed > 0) setEditTime(time => time + elapsed)
      handle = view.requestAnimationFrame(advance)
    }
    /** Keep the frozen sample across visibility changes and exclude hidden time. */
    const update = () => {
      if (handle !== undefined) view.cancelAnimationFrame(handle)
      previous = undefined
      handle = doc.hidden ? undefined : view.requestAnimationFrame(advance)
    }
    update()
    doc.addEventListener('visibilitychange', update)
    return () => {
      if (handle !== undefined) view.cancelAnimationFrame(handle)
      doc.removeEventListener('visibilitychange', update)
    }
  }, [realtimeEdit])

  const width = frame?.width ?? level.width
  const height = frame?.height ?? level.height
  const { width: designWidth, height: designHeight, scaling } = display
  const { width: deviceWidth, height: deviceHeight } = device
  const geometry = useMemo(() => resolveGameViewportGeometry(available, { width, height },
    { width: designWidth, height: designHeight, scaling }, { width: deviceWidth, height: deviceHeight }, projection, camera),
  [available, width, height, designWidth, designHeight, scaling, deviceWidth, deviceHeight, projection, camera])
  const sourceActors = useMemo(() => authoredActors(level), [level])
  const actors = frame?.actors ?? sourceActors
  const sampledTime = frame ? timeMs : editTime
  const visible = Boolean(geometry)

  useLayoutEffect(() => { if (!visible) onPresented?.(null) }, [visible, onPresented])
  useLayoutEffect(() => {
    const doc = host.current?.ownerDocument
    if (visible && !doc?.hidden) onPresented?.(doc?.defaultView?.performance.now() ?? performance.now())
  }, [visible, frame, sampledTime, onPresented])

  useEffect(() => {
    const element = stage.current
    if (!element || !geometry || !onCamera) return
    /** Zoom around the pointer in the design screen, inverting the device scale and offset. */
    const wheel = (event: WheelEvent) => {
      if (event.ctrlKey || event.metaKey) return
      event.preventDefault()
      const bounds = element.getBoundingClientRect()
      const point = gameFrameToDesign(geometry, { x: event.clientX - bounds.left, y: event.clientY - bounds.top })
      const pixels = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? bounds.height : 1)
      onCamera(current => zoomGameEditorCamera(current, Math.exp(-pixels / 500), { x: point.x - designWidth / 2, y: point.y - designHeight / 2 }))
    }
    element.addEventListener('wheel', wheel, { passive: false })
    return () => element.removeEventListener('wheel', wheel)
  }, [geometry, designWidth, designHeight, onCamera])

  /** Release a captured pan gesture on completion, cancellation, or capture loss. */
  const endPan = (id: number) => {
    if (pan.current?.id !== id) return
    pan.current = undefined
    setPanning(false)
  }

  return <div ref={host} className={`${styles.viewport} ${viewportStyles.host}`} data-dragging={dragging} onClick={event => {
    if (event.currentTarget === event.target && canEdit) onSelect()
  }}>
    {geometry && <div ref={stage} className={`${styles.stage} ${viewportStyles.stage}`} style={geometry.frame} data-panning={panning}
      onPointerDown={event => {
        if (!onCamera || event.button !== 1) return
        event.preventDefault()
        pan.current = { id: event.pointerId, x: event.clientX, y: event.clientY }
        event.currentTarget.setPointerCapture?.(event.pointerId)
        setPanning(true)
      }} onPointerMove={event => {
        const gesture = pan.current
        if (!onCamera || gesture?.id !== event.pointerId) return
        const dx = (event.clientX - gesture.x) / geometry.designToFrame.a
        const dy = (event.clientY - gesture.y) / geometry.designToFrame.d
        pan.current = { id: event.pointerId, x: event.clientX, y: event.clientY }
        onCamera(current => ({ ...current, x: current.x + dx, y: current.y + dy }))
      }} onPointerUp={event => endPan(event.pointerId)} onPointerCancel={event => endPan(event.pointerId)}
      onLostPointerCapture={event => endPan(event.pointerId)}
      onClick={event => { if (event.currentTarget === event.target && canEdit) onSelect() }}
      onDragOver={event => {
        const types = event.dataTransfer.types
        if (!canEdit || !types.some(type => type === GAME_COMPOSITION_DRAG_TYPE || type === 'text/plain'
          || (onPlaceDefinition && type === GAME_DEFINITION_DRAG_TYPE))) return
        event.preventDefault()
        const bounds = event.currentTarget.getBoundingClientRect()
        const position = gameFrameToWorld(geometry, { x: event.clientX - bounds.left, y: event.clientY - bounds.top })
        event.dataTransfer.dropEffect = position ? 'copy' : 'none'
        setDragging(Boolean(position))
      }} onDragLeave={event => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false)
      }} onDrop={event => {
        setDragging(false)
        if (!canEdit) return
        const bounds = event.currentTarget.getBoundingClientRect()
        const position = gameFrameToWorld(geometry, { x: event.clientX - bounds.left, y: event.clientY - bounds.top })
        if (!position) return
        const definitionId = event.dataTransfer.getData(GAME_DEFINITION_DRAG_TYPE)
        if (definitionId && onPlaceDefinition) {
          event.preventDefault()
          onPlaceDefinition(definitionId, position)
          return
        }
        const id = event.dataTransfer.getData(GAME_COMPOSITION_DRAG_TYPE) || event.dataTransfer.getData('text/plain')
        const composition = compositions.find(item => item.id === id)
        if (!composition) return
        event.preventDefault()
        onPlaceVisual(composition, position)
      }}>
      <div className={viewportStyles.design} style={{ width: display.width, height: display.height, transform: cssMatrix(geometry.designToFrame) }}
        onClick={event => { if (event.currentTarget === event.target && canEdit) onSelect() }}>
        <div className={styles.world} data-grid={showGrid} style={{ width, height, transform: cssMatrix(geometry.worldToDesign) }} onClick={event => {
          if (event.currentTarget === event.target && canEdit) onSelect()
        }}>
          {actors.map((actor, index) => {
            if (actor.hidden) return null
            const old = frame?.previousActors[index]
            const composition = compositions.find(item => item.id === actor.compositionId)
            return <ViewportActor key={actor.id} actor={actor} previous={interpolate && old?.id === actor.id ? old : undefined}
              alpha={frame?.alpha ?? 1} label={actor.name} selected={canEdit && actor.id === selectedId} target={frame?.targetId === actor.id}
              canSelect={canEdit} showDebug={showDebug} composition={composition} timeMs={sampledTime} renderVisual={renderVisual}
              onSelect={() => onSelect(actor.id)} />
          })}
        </div>
      </div>
    </div>}
  </div>
}
